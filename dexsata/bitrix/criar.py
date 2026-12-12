#!/usr/bin/env python3
"""Cria no Bitrix24 os funis, etapas e campos do projeto DEXSATA. Pode rodar de novo: só cria o que falta.
Uso: DX_WEBHOOK=https://<portal>/rest/<id>/<token>/ python3 criar.py [funis|campos|tudo] [--so=<nome do funil>]"""
import json, os, sys, time, urllib.request, urllib.error, unicodedata
import campos as C

W = os.environ['DX_WEBHOOK'].rstrip('/') + '/'
AQUI = os.path.dirname(os.path.abspath(__file__))

def chamar(metodo, **params):
    req = urllib.request.Request(W + metodo, data=json.dumps(params).encode(), headers={'Content-Type': 'application/json'})
    for tentativa in range(4):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                time.sleep(0.4)
                return json.load(r)
        except urllib.error.HTTPError as e:
            corpo = json.loads(e.read() or b'{}')
            if corpo.get('error') in ('QUERY_LIMIT_EXCEEDED', 'OPERATION_TIME_LIMIT') and tentativa < 3:
                time.sleep(3 * (tentativa + 1)); continue
            raise RuntimeError(f"{metodo}: {corpo.get('error')} {corpo.get('error_description')}") from None

def listar(metodo, **params):
    itens, inicio = [], 0
    while True:
        r = chamar(metodo, start=inicio, **params)
        itens += r['result'] if isinstance(r['result'], list) else []
        if 'next' not in r: return itens
        inicio = r['next']

chave = lambda s: ' '.join(''.join(ch if ch.isalnum() else ' ' for ch in unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower()).split())
CORES = {'A': '#39A8EF', 'G': '#7BD500', 'P': '#FF5752'}

def funis(so=None):
    esperados = json.load(open(os.path.join(AQUI, 'funis.json'), encoding='utf-8'))
    existentes = {chave(c['name']): c for c in chamar('crm.category.list', entityTypeId=2)['result']['categories']}
    ordem = 1000
    for f in esperados:
        ordem += 10
        if so and chave(so) != chave(f['nome']): continue
        cat = existentes.get(chave(f['nome']))
        if not cat:
            cat = chamar('crm.category.add', entityTypeId=2, fields={'name': f['nome'], 'sort': ordem})['result']['category']
            print(f"funil criado: {f['nome']} (nº {cat['id']})")
        etapas(cat['id'], f)

def etapas(cat, f):
    ent = f'DEAL_STAGE_{cat}'
    atuais = sorted(listar('crm.status.list', filter={'ENTITY_ID': ent}), key=lambda s: int(s['SORT']))
    nomes = {chave(s['NAME']) for s in atuais}
    if all(chave(e['nome']) in nomes for e in f['etapas']) and len(atuais) == len(f['etapas']):
        print(f"  {f['nome']}: etapas conferem ({len(atuais)})"); return
    sem = lambda s: (s.get('SEMANTICS') or (s.get('EXTRA') or {}).get('SEMANTICS') or '')
    livres = {'A': [s for s in atuais if sem(s) not in ('S', 'F')], 'G': [s for s in atuais if sem(s) == 'S'], 'P': [s for s in atuais if sem(s) == 'F']}
    usados, n = set(), 0
    prox = max([int(s['STATUS_ID'].split(':DX')[1]) for s in atuais if ':DX' in s['STATUS_ID']] + [0])
    # etapas finais primeiro: o Bitrix24 só aceita etapa em andamento com ordem menor que a da etapa de ganho
    for i, e in sorted(enumerate(f['etapas']), key=lambda p: p[1]['tipo'] == 'A'):
        ordem = (i + 1) * 10 + (0 if e['tipo'] == 'A' else 1000)
        igual = next((s for s in atuais if chave(s['NAME']) == chave(e['nome']) and s['ID'] not in usados), None)
        s = igual or next((x for x in livres[e['tipo']] if x['ID'] not in usados and chave(x['NAME']) not in {chave(y['nome']) for y in f['etapas']}), None)
        if s:
            usados.add(s['ID'])
            chamar('crm.status.update', id=s['ID'], fields={'NAME': e['nome'], 'SORT': ordem, 'COLOR': CORES[e['tipo']]})
        else:
            n += 1; prox += 1
            campos = {'ENTITY_ID': ent, 'STATUS_ID': f'C{cat}:DX{prox}', 'NAME': e['nome'], 'SORT': ordem, 'COLOR': CORES[e['tipo']]}
            if e['tipo'] == 'P': campos['SEMANTICS'] = 'F'
            chamar('crm.status.add', fields=campos)
    sobras = [s for s in atuais if s['ID'] not in usados]
    for s in sobras:
        try: chamar('crm.status.delete', id=s['ID'], params={'FORCED': 'Y'})
        except RuntimeError as x: print(f"  não removi a etapa padrão '{s['NAME']}': {x}")
    print(f"  {f['nome']}: {len(f['etapas'])} etapas ajustadas ({n} novas, {len(sobras)} padrão removidas)")

def definicao(cod, rotulo, tipo, lista=None):
    varios = tipo.endswith('*'); t = tipo.rstrip('*')
    ut = {'s': 'string', 't': 'string', 'e': 'enumeration', 'm': 'money', 'i': 'integer', 'n': 'double', 'd': 'date', 'dt': 'datetime', 'b': 'boolean', 'u': 'employee', 'f': 'file'}[t]
    rot = {'br': rotulo, 'en': rotulo}
    d = {'FIELD_NAME': 'UF_CRM_DX_' + cod, 'USER_TYPE_ID': ut, 'XML_ID': 'DX_' + cod, 'MULTIPLE': 'Y' if varios else 'N', 'MANDATORY': 'N', 'SHOW_FILTER': 'E',
         'EDIT_FORM_LABEL': rot, 'LIST_COLUMN_LABEL': rot, 'LIST_FILTER_LABEL': rot}
    if t == 't': d['SETTINGS'] = {'ROWS': 5}
    if t == 'n': d['SETTINGS'] = {'PRECISION': 2}
    if t == 'e': d['LIST'] = [{'VALUE': v, 'SORT': (i + 1) * 10, 'XML_ID': f'DX_{cod}_{i + 1}', 'DEF': 'N'} for i, v in enumerate(lista)]
    return d

def campos():
    for entidade, lista in (('company', C.EMPRESA), ('contact', C.CONTATO), ('deal', C.NEGOCIO)):
        ja = {f['FIELD_NAME'] for f in listar(f'crm.{entidade}.userfield.list')}
        criados = 0
        for item in lista:
            d = definicao(*item)
            if d['FIELD_NAME'] in ja: continue
            try: chamar(f'crm.{entidade}.userfield.add', fields=d); criados += 1
            except RuntimeError as x: print(f"  ERRO {entidade} {d['FIELD_NAME']}: {x}")
        print(f"{entidade}: {criados} campos criados, {len(lista) - criados} já existiam ou falharam")

if __name__ == '__main__':
    o = sys.argv[1] if len(sys.argv) > 1 else 'tudo'
    so = next((a[5:] for a in sys.argv if a.startswith('--so=')), None)
    if o in ('funis', 'tudo'): funis(so)
    if o in ('campos', 'tudo'): campos()
