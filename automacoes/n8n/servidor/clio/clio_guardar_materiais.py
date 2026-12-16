#!/usr/bin/env python3
"""Rotina da Clio (Hermes): guarda no painel o material que o CLIENTE mandou no grupo de WhatsApp.

O leitor dos grupos baixa imagem, vídeo e documento; o n8n descreve e diz quais são do cliente. Para cada um, o
leitor deixa uma ficha (.json) ao lado do arquivo. Este script sobe o arquivo para o painel, na pasta Materiais do
projeto do cliente, com a descrição, e avisa o n8n qual é o arquivo. Não acorda a agente: é trabalho mecânico.

Nada aqui fala com cliente. A chave do painel vem do ambiente do perfil (MCP_ACELERIQ_API_KEY) e o segredo do n8n de
/etc/aceleriq-leitor-grupos/webhook.segredo; nenhum dos dois é impresso.
Uso manual: python3 clio_guardar_materiais.py [--listar]
"""
import fcntl
import hashlib
import json
import os
import re
import stat
import sys
import time
import unicodedata
import urllib.error
import urllib.request

MIDIA = os.environ.get("CLIO_MIDIA_DIR") or "/var/lib/aceleriq-leitor-grupos/midia"  # a variável só serve para prova
MCP_URL = "https://jjjtkowvxemvituvywvf.supabase.co/functions/v1/mcp-server"
WEBHOOK = "https://blue-fly-822772.hostingersite.com/webhook/acq12-midia"
SEGREDO = "/etc/aceleriq-leitor-grupos/webhook.segredo"
ENV_PERFIL = "/root/.hermes/profiles/clio/.env"
REGISTRO = "/var/log/aceleriq-clio-materiais.log"
PROVEDOR = "baileys_3429"
MAX_POR_RODADA = 25
MAX_TENTATIVAS = 5


def anotar(texto):
    linha = time.strftime("%Y-%m-%d %H:%M:%S ") + texto
    try:
        with open(REGISTRO, "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass
    print(linha, file=sys.stderr)


def chave_do_painel():
    k = os.environ.get("MCP_ACELERIQ_API_KEY")
    if k:
        return k.strip()
    try:
        for linha in open(ENV_PERFIL, encoding="utf-8"):
            if linha.startswith("MCP_ACELERIQ_API_KEY="):
                return linha.split("=", 1)[1].strip().strip('"').strip("'")
    except OSError:
        pass
    return None


def painel(chave, ferramenta, argumentos):
    """Chama uma ferramenta do painel. Devolve (ok, dados ou texto do erro)."""
    corpo = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": ferramenta, "arguments": argumentos}}).encode("utf-8")
    req = urllib.request.Request(MCP_URL, data=corpo, method="POST", headers={
        "content-type": "application/json", "accept": "application/json, text/event-stream",
        "authorization": "Bearer " + chave, "mcp-protocol-version": "2025-06-18", "user-agent": "aceleriq-clio/1"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            bruto = r.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        return False, "HTTP %s" % e.code
    except Exception as e:
        return False, e.__class__.__name__
    texto = bruto.strip()
    if not texto.startswith("{"):
        dados = [l[5:].strip() for l in texto.splitlines() if l.startswith("data:")]
        texto = dados[-1] if dados else "{}"
    try:
        j = json.loads(texto)
    except ValueError:
        return False, "resposta ilegível"
    if j.get("error"):
        return False, str(j["error"].get("message", "erro"))[:200]
    res = j.get("result") or {}
    conteudo = res.get("structuredContent")
    if conteudo is None:
        try:
            conteudo = json.loads((res.get("content") or [{}])[0].get("text") or "{}")
        except ValueError:
            conteudo = {"texto": (res.get("content") or [{}])[0].get("text")}
    if res.get("isError") or (isinstance(conteudo, dict) and conteudo.get("ok") is False):
        return False, json.dumps(conteudo, ensure_ascii=False)[:300]
    return True, conteudo


def achar(d, nomes):
    """Procura um campo pelo nome em um resultado que pode vir embrulhado."""
    if isinstance(d, dict):
        for n in nomes:
            if d.get(n):
                return d[n]
        for v in d.values():
            r = achar(v, nomes)
            if r:
                return r
    return None


def slug(texto, teto=24):
    t = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")[:teto] or "cliente"


def nome_do_arquivo(f):
    quando = str(f.get("quando") or "")
    dia, hora = quando[:10], quando[11:16].replace(":", "")
    ext = os.path.splitext(f["arquivo"])[1].lstrip(".") or "bin"
    return "%s_%s_whatsapp_%s_%s.%s" % (dia or "sem-data", hora or "0000", slug(f.get("de")), f["hash"][:8], ext)


def descricao(f):
    quando = str(f.get("quando") or "")
    partes = ["Enviado por %s no grupo de WhatsApp em %s/%s às %s (guardado automaticamente pela Clio)." % (
        f.get("de") or "cliente", quando[8:10], quando[5:7], quando[11:16])]
    if f.get("nome"):
        partes.append("Nome original: %s." % f["nome"])
    if f.get("legenda"):
        partes.append('Mensagem que veio junto: "%s".' % str(f["legenda"])[:400])
    if f.get("descricao"):
        partes.append("O que é (descrição automática, conferir): %s" % str(f["descricao"])[:1200])
    return " ".join(partes)[:1900]


def _webhook(payload):
    try:
        segredo = open(SEGREDO, encoding="utf-8").read().strip()
    except OSError:
        return False
    req = urllib.request.Request(WEBHOOK, method="POST", data=json.dumps({"provedor": PROVEDOR, **payload}).encode("utf-8"),
        headers={"content-type": "application/json", "x-acq-segredo": segredo, "x-acq-carimbo": str(int(time.time())), "user-agent": "aceleriq-clio/1"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8")) if r.status == 200 else None
    except Exception:
        return False


def avisar_n8n(mensagem_id, file_id):
    r = _webhook({"arquivo": {"mensagem_id": mensagem_id, "file_id": file_id}})
    return isinstance(r, dict) and r.get("ok") is True and r.get("arquivo_id") == file_id


def consultar(f):
    return _webhook({"consulta_material": {"mensagem_id": f["mensagem_id"], "client_id": f["client_id"]}})


class Recusa(Exception):
    """Ficha ou arquivo inseguro/divergente: nada sobe."""


VINCULO = "vínculo: "  # prefixo de falha que nunca leva a desistir (o arquivo já está no painel)
HEX64 = re.compile(r"[0-9a-f]{64}")


def _dentro_da_midia(caminho):
    raiz = os.path.realpath(MIDIA)
    real = os.path.realpath(caminho)
    return real != raiz and os.path.commonpath([raiz, real]) == raiz


def _nome_seguro(nome):
    nome = str(nome or "")
    if not nome or nome.startswith(".") or "\x00" in nome or "/" in nome or "\\" in nome or nome != os.path.basename(nome):
        raise Recusa("nome de arquivo inseguro na ficha")
    return nome


def _ler_seguro(caminho):
    """Lê sem seguir link simbólico e só arquivo comum dentro da pasta de mídia."""
    if os.path.islink(caminho):
        raise Recusa("link simbólico recusado")
    if not _dentro_da_midia(caminho):
        raise Recusa("caminho fora da pasta de mídia")
    try:
        fd = os.open(caminho, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except OSError as e:
        raise Recusa("não abriu o original (%s)" % e.__class__.__name__)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise Recusa("não é arquivo comum")
        partes = []
        while True:
            b = os.read(fd, 1 << 20)
            if not b:
                break
            partes.append(b)
        dados = b"".join(partes)
        if len(dados) != st.st_size:
            raise Recusa("arquivo mudou durante a leitura")
        return dados
    finally:
        os.close(fd)


def _gravar_atomico(destino, conteudo, sem_sobrescrever=False):
    """Temporário + fsync + publicação atômica. Com sem_sobrescrever, FileExistsError se o destino já existir."""
    tmp = "%s.tmp.%d.%s" % (destino, os.getpid(), os.urandom(4).hex())
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o640)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as m:
            m.write(conteudo)
            m.flush()
            os.fsync(m.fileno())
        if sem_sobrescrever:
            os.link(tmp, destino)
        else:
            os.replace(tmp, destino)
    finally:
        if os.path.lexists(tmp):
            os.remove(tmp)
    try:
        dfd = os.open(os.path.dirname(destino) or ".", os.O_RDONLY)
        try:
            os.fsync(dfd)
        finally:
            os.close(dfd)
    except OSError:
        pass


def _ler_json(caminho):
    if os.path.islink(caminho):
        raise Recusa("link simbólico recusado")
    with open(caminho, encoding="utf-8") as m:
        return json.load(m)


def _conferir_contra_ficha(f, sha, tamanho):
    h = str(f.get("hash") or "").lower()
    if HEX64.fullmatch(h) and h != sha:
        raise Recusa("hash diverge da ficha")
    if f.get("bytes") is not None and int(f["bytes"]) != tamanho:
        raise Recusa("tamanho diverge da ficha")


def _conferir_checkpoint(cp, f, sha=None, tamanho=None):
    if str(cp.get("mensagem_id")) != str(f["mensagem_id"]) or str(cp.get("client_id")) != str(f["client_id"]):
        raise Recusa("checkpoint .enviado diverge da ficha (mensagem/cliente)")
    if not cp.get("file_id") or not HEX64.fullmatch(str(cp.get("sha256") or "")) or not isinstance(cp.get("size_bytes"), int):
        raise Recusa("checkpoint .enviado incompleto")
    _conferir_contra_ficha(f, cp["sha256"], cp["size_bytes"])
    if sha is not None and (sha != cp["sha256"] or tamanho != cp["size_bytes"]):
        raise Recusa("arquivo diverge do que foi enviado (hash/tamanho)")


def _avisar_e_marcar(base, f, cp):
    """Só marca .guardado se o n8n confirmar. Falha aqui é de vínculo: a próxima rodada repete só o aviso."""
    if not avisar_n8n(f["mensagem_id"], cp["file_id"]):
        return VINCULO + "n8n não confirmou o aviso (repete só o aviso)", None
    _gravar_atomico(base + ".guardado", json.dumps({"file_id": cp["file_id"], "nome": cp.get("nome"), "avisou_n8n": True,
                                                    "em": time.strftime("%Y-%m-%dT%H:%M:%S")}))
    return None, {"cliente": f.get("cliente"), "nome": cp.get("nome"), "file_id": cp["file_id"]}


def guardar(chave, ficha_arq):
    """Sobe um material. Nunca apaga o original: a retenção é outra rotina."""
    if os.path.islink(ficha_arq) or not _dentro_da_midia(ficha_arq):
        raise Recusa("ficha fora da pasta de mídia ou link simbólico")
    base = ficha_arq[:-5]
    if os.path.exists(base + ".guardado"):
        return None, None
    f = _ler_json(ficha_arq)
    for campo in ("mensagem_id", "client_id", "arquivo"):
        if not f.get(campo):
            raise Recusa("ficha sem %s" % campo)
    original = os.path.join(MIDIA, _nome_seguro(f["arquivo"]))
    enviado = base + ".enviado"
    if os.path.lexists(enviado):  # já finalizado no painel: nunca sobe de novo, só repete o aviso
        cp = _ler_json(enviado)
        if os.path.lexists(original):
            dados = _ler_seguro(original)
            _conferir_checkpoint(cp, f, hashlib.sha256(dados).hexdigest(), len(dados))
        else:
            _conferir_checkpoint(cp, f)
        return _avisar_e_marcar(base, f, cp)
    if not os.path.lexists(original):
        return "sem_arquivo", None
    dados = _ler_seguro(original)
    sha = hashlib.sha256(dados).hexdigest()
    _conferir_contra_ficha(f, sha, len(dados))
    if f.get("hash") != sha or f.get("bytes") != len(dados):
        raise Recusa("manifesto sem hash ou tamanho válido")
    destino = consultar(f)
    if not isinstance(destino, dict) or destino.get("ok") is not True:
        return VINCULO + "destino não confirmado", None
    if destino.get("client_id") != f["client_id"] or destino.get("tipo") != f.get("tipo"):
        raise Recusa("cliente ou tipo divergente")
    if destino.get("arquivo_id"):
        return VINCULO + "vínculo preexistente, reconciliar sem duplicar", None
    f["project_id"] = destino.get("project_id")
    idem = "clio-midia:" + hashlib.sha256(str(f["mensagem_id"]).encode("utf-8")).hexdigest()[:40]
    mime = str(f.get("mime") or "application/octet-stream").split(";")[0].strip()
    args = {"client_id": f["client_id"], "file_name": nome_do_arquivo(f), "mime_type": mime, "size_bytes": len(dados), "sha256": sha,
            "folder": "materiais", "description": descricao(f), "tags": ["grupo-whatsapp", f.get("tipo") or "arquivo"], "idempotency_key": idem}
    if f.get("project_id"):
        args["project_id"] = f["project_id"]
    ok, r = painel(chave, "aceleriq_prepare_file_upload", args)
    if not ok:
        return "painel recusou o preparo: %s" % r, None
    file_id = achar(r, ["file_id", "id"])
    url = achar(r, ["upload_url", "signed_upload_url", "signed_url", "url"])
    if not file_id:
        return "preparo sem id do arquivo", None
    if url:
        cab = {"content-type": mime, "x-upsert": "true"}
        extra = achar(r, ["upload_headers", "headers"])
        if isinstance(extra, dict):
            cab.update({str(k).lower(): str(v) for k, v in extra.items()})
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=dados, method=str(achar(r, ["upload_method", "method"]) or "PUT").upper(), headers=cab), timeout=300) as up:
                if up.status >= 300:
                    return "envio falhou (HTTP %s)" % up.status, None
        except urllib.error.HTTPError as e:
            return "envio falhou (HTTP %s)" % e.code, None
        except Exception as e:
            return "envio falhou (%s)" % e.__class__.__name__, None
    ok, r2 = painel(chave, "aceleriq_finalize_file_upload", {"file_id": file_id, "sha256": sha, "idempotency_key": idem})  # o painel exige a mesma chave do preparo
    if not ok:
        return "painel recusou a confirmação: %s" % r2, None
    cp = {"mensagem_id": str(f["mensagem_id"]), "client_id": str(f["client_id"]), "sha256": sha, "size_bytes": len(dados),
          "file_id": str(file_id), "nome": args["file_name"], "em": time.strftime("%Y-%m-%dT%H:%M:%S")}
    try:
        _gravar_atomico(enviado, json.dumps(cp, ensure_ascii=False), sem_sobrescrever=True)
    except FileExistsError:  # outro processo gravou: só aceita se for idêntico
        existente = _ler_json(enviado)
        _conferir_checkpoint(existente, f, sha, len(dados))
        if str(existente["file_id"]) != str(file_id):
            raise Recusa("checkpoint .enviado com outro file_id")
        cp = existente
    return _avisar_e_marcar(base, f, cp)


def _travar(base):
    """Trava exclusiva por ficha; None se outro processo já está nela."""
    fd = os.open(base + ".trava", os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0), 0o640)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        os.close(fd)
        return None
    return fd


def processar(chave, arq):
    base = arq[:-5]
    try:
        fd = _travar(base)
    except OSError as e:
        anotar("não travou a ficha: %s" % e.__class__.__name__)
        return
    if fd is None:
        return  # outra rodada está nesta ficha
    try:
        if os.path.exists(base + ".guardado"):
            return
        try:
            erro, feito = guardar(chave, arq)
        except Recusa as e:
            erro, feito = "recusado: %s" % e, None
        except Exception as e:  # ficha quebrada, disco, etc.
            erro, feito = e.__class__.__name__, None
        if feito:
            anotar("guardado: %s | %s" % (feito["cliente"], feito["nome"]))
            return
        if erro is None:
            return
        n = 1
        try:
            n = int(open(base + ".tentativas").read().strip() or "0") + 1
        except (OSError, ValueError):
            pass
        _gravar_atomico(base + ".tentativas", str(n))
        anotar("não guardou (%d/%d): %s" % (n, MAX_TENTATIVAS, erro))
        if erro.startswith(VINCULO) or os.path.lexists(base + ".enviado"):
            return  # falha de vínculo nunca vira desistência definitiva
        if n >= MAX_TENTATIVAS or erro == "sem_arquivo":
            _gravar_atomico(base + ".desistiu", str(erro))
    finally:
        os.close(fd)


def main():
    fichas = sorted(os.path.join(MIDIA, n) for n in os.listdir(MIDIA) if n.endswith(".json")) if os.path.isdir(MIDIA) else []
    pendentes = [a for a in fichas if not os.path.exists(a[:-5] + ".guardado")
                 and (os.path.exists(a[:-5] + ".enviado") or not os.path.exists(a[:-5] + ".desistiu"))]
    if "--listar" in sys.argv:
        print("fichas: %d | por guardar: %d" % (len(fichas), len(pendentes)))
        return 0
    if pendentes:
        chave = chave_do_painel()
        if not chave:
            anotar("sem a chave do painel no ambiente do perfil; nada guardado")
        else:
            # Em falha persistente, as fichas menos recentemente tentadas passam primeiro.
            def tentativa(arq):
                try:
                    return os.stat(arq[:-5] + ".tentativas", follow_symlinks=False).st_mtime_ns
                except OSError:
                    return 0
            for arq in sorted(pendentes, key=tentativa)[:MAX_POR_RODADA]:
                processar(chave, arq)
    # Trabalho mecânico: a agente não precisa acordar.
    print(json.dumps({"wakeAgent": False}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
