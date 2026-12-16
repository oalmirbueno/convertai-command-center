"""O-145: preservação do original, checkpoint .enviado e aviso ao n8n. Só mocks e temporários, sem rede."""
from pathlib import Path
import contextlib
import fcntl
import hashlib
import io
import json
import os
import shutil
import tempfile
import unittest
from unittest import mock

import clio_guardar_materiais as cg

TIPOS = [("imagem", "image/jpeg", ".jpg"), ("video", "video/mp4", ".mp4"), ("documento", "application/pdf", ".pdf")]


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="clio-o145-")
        self.fora = tempfile.mkdtemp(prefix="clio-o145-fora-")
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.addCleanup(shutil.rmtree, self.fora, True)
        for alvo, valor in (("MIDIA", self.dir), ("REGISTRO", os.path.join(self.fora, "log"))):
            p = mock.patch.object(cg, alvo, valor)
            p.start()
            self.addCleanup(p.stop)
        self.painel = mock.Mock(side_effect=self._painel)
        self.aviso = mock.Mock(return_value=True)
        self.upload = mock.Mock(side_effect=self._upload)
        for alvo, valor in (("painel", self.painel), ("avisar_n8n", self.aviso)):
            p = mock.patch.object(cg, alvo, valor)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.object(cg.urllib.request, "urlopen", self.upload)
        p.start()
        self.addCleanup(p.stop)
        consulta = mock.patch.object(cg, "consultar", lambda f: dict(ok=True,client_id=f["client_id"],tipo=f["tipo"]))
        consulta.start()
        self.addCleanup(consulta.stop)
        self.finalize_ok = True
        self.file_id = "f-1"

    def _painel(self, chave, ferramenta, args):
        if ferramenta == "aceleriq_prepare_file_upload":
            return True, {"data": {"file_id": self.file_id, "upload_url": "https://exemplo.invalid/up"}}
        if ferramenta == "aceleriq_finalize_file_upload":
            return (True, {"ok": True}) if self.finalize_ok else (False, "falhou")
        raise AssertionError(ferramenta)

    def _upload(self, req, timeout=None):
        r = mock.MagicMock()
        r.__enter__.return_value.status = 200
        return r

    def ficha(self, tipo="imagem", mime="image/jpeg", ext=".jpg", conteudo=b"conteudo-teste", **extra):
        h = hashlib.sha256(conteudo).hexdigest()
        nome = h + ext
        with open(os.path.join(self.dir, nome), "wb") as m:
            m.write(conteudo)
        f = {"mensagem_id": "msg-" + tipo, "client_id": "cli-teste", "cliente": "Cliente Teste", "arquivo": nome, "tipo": tipo,
             "mime": mime, "bytes": len(conteudo), "hash": h, "de": "Pessoa Teste", "quando": "2026-12-16T10:00:00"}
        f.update(extra)
        arq = os.path.join(self.dir, "msg-%s.json" % tipo)
        with open(arq, "w") as m:
            json.dump(f, m)
        return arq, os.path.join(self.dir, nome)

    def rodar(self):
        with mock.patch.object(cg, "chave_do_painel", return_value="chave-falsa"), \
                mock.patch.object(cg.sys, "argv", ["x"]), contextlib.redirect_stdout(io.StringIO()) as out, \
                contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(cg.main(), 0)
        self.assertEqual(json.loads(out.getvalue()), {"wakeAgent": False})

    def chamadas(self, ferramenta):
        return [c for c in self.painel.call_args_list if c.args[1] == ferramenta]

    def existe(self, arq, sufixo):
        return os.path.exists(arq[:-5] + sufixo)


class Sucesso(Base):
    def test_tres_tipos_preservam_original_e_marcam(self):
        for tipo, mime, ext in TIPOS:
            with self.subTest(tipo=tipo):
                arq, orig = self.ficha(tipo, mime, ext, conteudo=tipo.encode() * 10)
                self.rodar()
                self.assertTrue(os.path.exists(orig), "original nunca pode ser removido")
                self.assertTrue(self.existe(arq, ".guardado"))
                cp = json.loads(Path(arq[:-5] + ".enviado").read_text())
                self.assertEqual((cp["mensagem_id"], cp["client_id"], cp["sha256"], cp["file_id"]),
                                 ("msg-" + tipo, "cli-teste", hashlib.sha256(tipo.encode() * 10).hexdigest(), "f-1"))
                self.assertTrue(json.loads(Path(arq[:-5] + ".guardado").read_text())["avisou_n8n"])
        self.assertEqual(len(self.chamadas("aceleriq_prepare_file_upload")), 3)
        self.assertEqual(len(self.chamadas("aceleriq_finalize_file_upload")), 3)
        args = self.chamadas("aceleriq_prepare_file_upload")[0].args[2]  # contrato inalterado
        self.assertEqual(set(args), {"client_id", "file_name", "mime_type", "size_bytes", "sha256", "folder", "description",
                                     "tags", "idempotency_key"})

    def test_reexecucao_depois_de_guardado_nao_duplica(self):
        arq, orig = self.ficha()
        self.rodar()
        self.rodar()
        self.assertEqual(len(self.chamadas("aceleriq_prepare_file_upload")), 1)
        self.assertEqual(self.aviso.call_count, 1)
        self.assertTrue(os.path.exists(orig))


class Falhas(Base):
    def test_aviso_falha_repete_so_aviso_e_nunca_desiste(self):
        arq, orig = self.ficha()
        self.aviso.return_value = False
        for _ in range(cg.MAX_TENTATIVAS + 2):
            self.rodar()
        self.assertFalse(self.existe(arq, ".guardado"))
        self.assertFalse(self.existe(arq, ".desistiu"), "falha de vínculo não é desistência")
        self.assertTrue(self.existe(arq, ".enviado"))
        self.assertEqual(len(self.chamadas("aceleriq_prepare_file_upload")), 1)
        self.assertEqual(len(self.chamadas("aceleriq_finalize_file_upload")), 1)
        self.assertEqual(self.upload.call_count, 1)
        self.aviso.return_value = True
        self.rodar()
        self.assertTrue(self.existe(arq, ".guardado"))
        self.assertEqual(len(self.chamadas("aceleriq_prepare_file_upload")), 1)
        self.assertEqual(self.aviso.call_args.args, ("msg-imagem", "f-1"))
        self.assertTrue(os.path.exists(orig))

    def test_aviso_retoma_mesmo_com_desistiu_antigo(self):
        arq, _ = self.ficha()
        self.aviso.return_value = False
        self.rodar()
        Path(arq[:-5] + ".desistiu").write_text("antigo")
        self.aviso.return_value = True
        self.rodar()
        self.assertTrue(self.existe(arq, ".guardado"))

    def test_finalize_falha_sem_checkpoint_nem_guardado(self):
        arq, orig = self.ficha()
        self.finalize_ok = False
        self.rodar()
        self.assertFalse(self.existe(arq, ".enviado"))
        self.assertFalse(self.existe(arq, ".guardado"))
        self.aviso.assert_not_called()
        self.finalize_ok = True
        self.rodar()
        self.assertTrue(self.existe(arq, ".guardado"))
        self.assertTrue(os.path.exists(orig))

    def test_upload_falha(self):
        arq, orig = self.ficha()
        self.upload.side_effect = OSError("sem rede")
        self.rodar()
        self.assertEqual(len(self.chamadas("aceleriq_finalize_file_upload")), 0)
        self.assertFalse(self.existe(arq, ".enviado"))
        self.assertTrue(os.path.exists(orig))

    def test_preparo_falha_ate_desistir(self):
        arq, orig = self.ficha()
        self.painel.side_effect = lambda *a: (False, "HTTP 500")
        for _ in range(cg.MAX_TENTATIVAS):
            self.rodar()
        self.assertTrue(self.existe(arq, ".desistiu"))
        self.assertTrue(os.path.exists(orig))


class Recusas(Base):
    def assert_recusado(self, arq):
        self.rodar()
        self.painel.assert_not_called()
        self.aviso.assert_not_called()
        self.assertFalse(self.existe(arq, ".guardado"))
        self.assertIn("recusado", Path(cg.REGISTRO).read_text())

    def test_path_traversal(self):
        alvo = os.path.join(self.fora, "segredo.txt")
        Path(alvo).write_text("x")
        for nome in ("../" + os.path.basename(self.fora) + "/segredo.txt", alvo, "sub/../x", ".oculto"):
            with self.subTest(nome=nome):
                arq, _ = self.ficha()
                f = json.loads(Path(arq).read_text())
                f["arquivo"] = nome
                Path(arq).write_text(json.dumps(f))
                self.assert_recusado(arq)

    def test_symlink_no_original(self):
        alvo = os.path.join(self.fora, "alvo.jpg")
        Path(alvo).write_bytes(b"conteudo-teste")
        arq, orig = self.ficha()
        os.remove(orig)
        os.symlink(alvo, orig)
        self.assert_recusado(arq)
        self.assertTrue(os.path.exists(alvo))

    def test_symlink_na_ficha(self):
        arq, _ = self.ficha()
        real = os.path.join(self.fora, "ficha.json")
        shutil.move(arq, real)
        os.symlink(real, arq)
        self.assert_recusado(arq)

    def test_hash_divergente(self):
        arq, _ = self.ficha(hash="0" * 64)
        self.assert_recusado(arq)

    def test_tamanho_divergente(self):
        arq, _ = self.ficha(bytes=999)
        self.assert_recusado(arq)

    def test_arquivo_alterado_depois_do_enviado(self):
        arq, orig = self.ficha()
        self.aviso.return_value = False
        self.rodar()
        Path(orig).write_bytes(b"outro conteudo")
        self.aviso.reset_mock()
        self.aviso.return_value = True
        self.rodar()
        self.aviso.assert_not_called()
        self.assertFalse(self.existe(arq, ".guardado"))
        self.assertEqual(len(self.chamadas("aceleriq_prepare_file_upload")), 1)

    def test_checkpoint_de_outro_cliente(self):
        arq, _ = self.ficha()
        self.aviso.return_value = False
        self.rodar()
        cp = json.loads(Path(arq[:-5] + ".enviado").read_text())
        cp["client_id"] = "outro"
        Path(arq[:-5] + ".enviado").write_text(json.dumps(cp))
        self.aviso.reset_mock()
        self.aviso.return_value = True
        self.rodar()
        self.aviso.assert_not_called()
        self.assertFalse(self.existe(arq, ".guardado"))


class Corrida(Base):
    def test_trava_ocupada_pula_sem_contar_tentativa(self):
        arq, _ = self.ficha()
        fd = os.open(arq[:-5] + ".trava", os.O_RDWR | os.O_CREAT)
        self.addCleanup(os.close, fd)
        fcntl.flock(fd, fcntl.LOCK_EX)
        self.rodar()
        self.painel.assert_not_called()
        self.assertFalse(self.existe(arq, ".tentativas"))

    def test_checkpoint_concorrente_divergente_nao_sobrescreve(self):
        arq, _ = self.ficha()
        enviado = arq[:-5] + ".enviado"

        def outro_processo(*a, **k):  # outro processo grava .enviado entre o finalize e o checkpoint
            cp = {"mensagem_id": "msg-imagem", "client_id": "cli-teste", "sha256": hashlib.sha256(b"conteudo-teste").hexdigest(),
                  "size_bytes": 14, "file_id": "f-OUTRO", "nome": "x"}
            if not os.path.exists(enviado):
                Path(enviado).write_text(json.dumps(cp))
            return self._upload(*a, **k)

        self.upload.side_effect = outro_processo
        self.rodar()
        self.assertEqual(json.loads(Path(enviado).read_text())["file_id"], "f-OUTRO")
        self.aviso.assert_not_called()
        self.assertFalse(self.existe(arq, ".guardado"))

    def test_gravacao_atomica_sem_sobrescrever(self):
        destino = os.path.join(self.dir, "a.enviado")
        cg._gravar_atomico(destino, "1", sem_sobrescrever=True)
        with self.assertRaises(FileExistsError):
            cg._gravar_atomico(destino, "2", sem_sobrescrever=True)
        self.assertEqual(Path(destino).read_text(), "1")
        self.assertEqual([n for n in os.listdir(self.dir) if ".tmp." in n], [])


class Contrato(Base):
    def test_recusa_destino_e_preexistente(self):
        arq, _ = self.ficha()
        for destino in (None, {"ok":False}, {"ok":True,"client_id":"outro","tipo":"imagem"},
                        {"ok":True,"client_id":"cli-teste","tipo":"imagem","arquivo_id":"existente"}):
            with mock.patch.object(cg,"consultar",return_value=destino):
                try:
                    self.assertTrue(cg.guardar("teste",arq)[0])
                except cg.Recusa:
                    pass
                self.painel.assert_not_called()


class Confirmacao(unittest.TestCase):
    def test_resposta_exata(self):
        for resposta, esperado in [({"ok":True},False),({"ok":True,"arquivo_id":"outro"},False),
                                     ({"ok":True,"arquivo_id":"id"},True)]:
            with mock.patch.object(cg,"_webhook",return_value=resposta):
                self.assertIs(cg.avisar_n8n("m","id"),esperado)


if __name__ == "__main__":
    unittest.main()
