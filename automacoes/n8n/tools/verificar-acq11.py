#!/usr/bin/env python3
"""Prova de hash do ACQ-11 (stdlib, sem rede, sem escrever em disco, sem arquivo de referência).

Uso: python3 -I tools/verificar-acq11.py [gerado.json]

Reconstrói em memória name, nodes, connections, settings a partir do JSON gerado:
nome fixo; ordem de chaves canônica só nos nós com retryOnFail; no AMBIENTES embutido,
o perfil ao vivo de ACQ-06/07/09 do gerador (dry_run false e ESCRITAS_DO_COMERCIAL).
Serializa com json.dumps(ensure_ascii=False) e compara o sha256 com o alvo.
"""
import ast
import hashlib
import json
import sys
from pathlib import Path

SHA_ALVO = '473575bb489999ba2482bf947b336a4b39ee942cfc91a4fca467053d70b74f15'
BASE = Path(__file__).resolve().parent.parent
GERADO = BASE / 'workflows-test' / 'pos' / 'ACQ-11-Mensagem-Da-Semana.json'
GERADOR = BASE / 'build' / 'gerar.mjs'
NOME = 'Clientes: mensagem da semana no grupo (seg, qua, sex)'
AO_VIVO = ('ACQ-06', 'ACQ-07', 'ACQ-09')
ORDEM_NO = ('id', 'name', 'type', 'typeVersion', 'retryOnFail', 'maxTries', 'waitBetweenTries',
            'onError', 'position', 'parameters', 'credentials')
P_AMB, P_AMBS = 'const AMBIENTE = ', 'const AMBIENTES = '


def escritas_do_comercial():
    pre = 'const ESCRITAS_DO_COMERCIAL = '
    for linha in GERADOR.read_text(encoding='utf-8').splitlines():
        if linha.startswith(pre) and linha.rstrip().endswith(';'):
            return ast.literal_eval(linha[len(pre):].rstrip()[:-1])
    raise SystemExit('FALHA: ESCRITAS_DO_COMERCIAL não encontrada no gerador')


def aplicar_perfil(js, escritas):
    linhas = js.split('\n')
    amb = next((json.loads(l[len(P_AMB):-1]) for l in linhas if l.startswith(P_AMB) and l.endswith(';')), None)
    for i, l in enumerate(linhas):
        if amb is not None and l.startswith(P_AMBS) and l.endswith(';'):
            ambs = json.loads(l[len(P_AMBS):-1])
            e = ambs['ambientes'][amb]
            for w in AO_VIVO:
                e['dry_run_por_workflow'][w] = False
            e['escritas_liberadas'] = e['escritas_liberadas'] + [t for t in escritas if t not in e['escritas_liberadas']]
            linhas[i] = P_AMBS + json.dumps(ambs, ensure_ascii=False, separators=(',', ':')) + ';'
    return '\n'.join(linhas)


def main():
    caminho = Path(sys.argv[1]) if len(sys.argv) > 1 else GERADO
    ger = json.loads(caminho.read_text(encoding='utf-8'))
    escritas = escritas_do_comercial()
    nos = []
    for no in ger['nodes']:
        js = (no.get('parameters') or {}).get('jsCode')
        if isinstance(js, str):
            no['parameters']['jsCode'] = aplicar_perfil(js, escritas)
        if 'retryOnFail' in no:
            no = {**{k: no[k] for k in ORDEM_NO if k in no}, **{k: v for k, v in no.items() if k not in ORDEM_NO}}
        nos.append(no)
    api = {'name': NOME, 'nodes': nos, 'connections': ger['connections'], 'settings': ger['settings']}
    h = hashlib.sha256(json.dumps(api, ensure_ascii=False).encode('utf-8')).hexdigest()
    print('sha256:', h)
    print('alvo:  ', SHA_ALVO)
    if h != SHA_ALVO:
        print('RESULTADO: DIVERGENTE')
        return 1
    print('RESULTADO: idêntico')
    return 0


if __name__ == '__main__':
    sys.exit(main())
