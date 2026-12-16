# O-145 | Revisão antes da janela

O leitor guarda o original com manifesto e hash antes da descrição. A Clio confere o destino, envia para materiais, registra a finalização em .enviado e só marca .guardado após retorno positivo com o mesmo ID. Se a resposta do vínculo se perder, repete só a confirmação. O SQL verifica cliente, tipo, arquivo interno ativo, hash disponível, objeto e tamanho. A descrição posterior preserva o vínculo. Os originais ficam retidos mesmo após sucesso. O descarte futuro exige política separada.

## Prova local

A partir de servidor, com Node 22+, Python 3 e @electric-sql/pglite 0.6.3 disponível para o145, executar em ambiente isolado com exportações confiáveis fora do Git.

    node --test leitor-grupos/*.test.mjs ../test/midia.test.mjs
    (cd clio && python3 -B -m unittest test_preservacao)
    node o145/teste.mjs
    node o145/integracao.mjs
    node o145/compor.mjs "$EXPORTACAO_LOCAL"

27 testes JS, 19 Python, 16 SQL e três integrações locais com dados fictícios. Simulam upload, armazenamento, rede e perda da resposta após gravar o vínculo. PGlite executa as funções em esquema mínimo e verifica reversão e reaplicação. A composição testada contra f14aa0b2 e 42af8548 preserva o modelo da exportação e testa a decisão de destino. Não importar a saída bruta do gerador, que tem outra configuração de IA. Sem segundo argumento a composição apenas valida. Um caminho novo como segundo argumento cria prévia privada. Nunca versionar exportações de ambiente.

## Antes de liberar

1. Comparar leitor e Clio instalados, configuração e permissões. Dimensionar retenção e espaço. Conferir proprietário e privilégios das funções existentes e guardar definições atuais, binários, fluxo ativo e configuração em local protegido.
2. Coordenar com o responsável pelo ACQ-12. Conferir versão após monitoramento, evitar reversão automática sobre a mudança e conferir a composição em prévia. Verificar autenticação e conexões dos novos nós. Consulta e vínculo devem passar sem chamada ao modelo.
3. Em homologação, usar as funções corrigida.sql e vinculo.sql juntas em transação sobre as existentes. Validar permissões reais, fluxo, importador e leitor com três mídias sintéticas, falha da IA, falha de confirmação e repetição. Exigir um único objeto por material, hash dos bytes, cliente, vínculo e ausência de aviso externo. Conferir também perda da resposta da finalização antes de .enviado.
4. Só na janela autorizada, após homologação, aplicar nessa ordem. Interromper se houver divergência, duplicação, espaço insuficiente ou rejeição do vínculo. Para reverter, restaurar componentes em ordem inversa e definições capturadas na janela. base*.sql são referências de teste. Preservar originais, filas e registros. Não repetir lotes nem reconciliar automaticamente fichas antigas.
