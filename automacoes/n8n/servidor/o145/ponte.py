"""Adaptador de ensaio sem rede. O processo Node responde com o resultado do SQL local."""
import sys, pathlib, hashlib, json, os
from unittest.mock import MagicMock
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent.parent/'clio'))
import clio_guardar_materiais as c
root,mid,fid=sys.argv[1:]
base=pathlib.Path(root)/'midia'
c.MIDIA=str(base)
ficha=base/(mid+'.json')
f=json.loads(ficha.read_text())
calls=[]
def painel(key,op,a):
    calls.append(op)
    if op=='aceleriq_prepare_file_upload':
        assert a['client_id']==f['client_id'] and a['folder']=='materiais'
        return True,dict(file_id=fid,upload_url='https://example.invalid/objeto')
    assert op=='aceleriq_finalize_file_upload'
    assert hashlib.sha256((base.parent/fid).read_bytes()).hexdigest()==a['sha256']
    return True,dict(file_id=fid,status='ready')
def put(req,**kwargs):
    with (base.parent/fid).open('xb') as fp: fp.write(req.data)
    res=MagicMock()
    res.__enter__.return_value.status=200
    return res
def avisar(m,i):
    print(json.dumps(dict(id=m,file=i)),flush=True)
    return json.loads(input())['ok']
c.consultar=lambda m: dict(ok=True,client_id=m["client_id"],tipo=m["tipo"])
c.painel=painel
c.urllib.request.urlopen=put
c.avisar_n8n=avisar
def run(): return c.guardar('teste',str(ficha))
assert run()[0] and not ficha.with_suffix('.guardado').exists()
assert (base/f['arquivo']).exists()
assert run()[0] is None and ficha.with_suffix('.guardado').exists()
run()
assert len(calls)==2 and (base/f['arquivo']).exists()
