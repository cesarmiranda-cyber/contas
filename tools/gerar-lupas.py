#!/usr/bin/env python3
"""Gera as imagens da rotulagem nutricional frontal (lupa "ALTO EM") conforme a IN 75/2020, Anexo XVIII.
Proporções (Y = altura da letra "A" de "ALTO EM"; Z = largura da letra "I"):
  borda externa 1Z, cantos arredondados; margem interna 2Z; distância entre blocos 2Z;
  módulos do título e dos nutrientes: altura 3Y, largura 8Y, cantos arredondados;
  lupa à esquerda do bloco "ALTO EM", a 1Z da borda do bloco, altura 3Y, inclinada 30°;
  círculo da lupa: diâmetro 1,7Y, espessura 1,4Z; cabo: comprimento 1,3Y, espessura 2,6Z, pontas arredondadas;
  "ALTO EM": preto em fundo branco; nutrientes: branco em fundo preto; negrito, caixa alta; texto do título termina a 2Z da lateral direita.
Fonte do original: Arial Narrow negrito; aqui usa-se Liberation Sans Bold condensada (mesma métrica do Arial, a 82% da largura).
Uso: python3 tools/gerar-lupas.py   (grava em modelos/lupa/<formato>-<nutrientes>.png)"""
import itertools, math, os
from PIL import Image, ImageDraw, ImageFont

FONTE = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'
NUT = {'acucAdic': ['AÇÚCAR', 'ADICIONADO'], 'gordSat': ['GORDURA', 'SATURADA'], 'sodio': ['SÓDIO']}
ORDEM = ['acucAdic', 'gordSat', 'sodio']
SS = 3          # supersampling
Y = 100         # altura da letra A (px, antes do supersampling)

def fonte_para_altura_A(alvo):
    tam = 20
    while True:
        f = ImageFont.truetype(FONTE, tam); b0 = f.getbbox('A'); im = Image.new('L', (b0[2] + 8, b0[3] + 8), 0); ImageDraw.Draw(im).text((4, 4), 'A', font=f, fill=255)
        b = im.getbbox()
        if b and b[3] - b[1] >= alvo: return f
        tam += 1

def texto_img(txt, fonte, cor, cond=0.82):
    b = fonte.getbbox(txt)
    im = Image.new('RGBA', (b[2] + 8, b[3] + 8), (0, 0, 0, 0)); ImageDraw.Draw(im).text((4, 4), txt, font=fonte, fill=cor)
    im = im.crop(im.getbbox())
    return im.resize((max(1, int(im.size[0] * cond)), im.size[1]), Image.LANCZOS)

def gerar(layout, chaves, saida):
    y = Y * SS; f = fonte_para_altura_A(y)
    zi = texto_img('I', f, (0, 0, 0, 255)); z = zi.size[0]
    esp, marg, gap = z, 2 * z, 2 * z
    mw, mh, r = 8 * y, 3 * y, int(0.55 * y)
    blocos = ['alto'] + list(chaves); n = len(blocos)
    if layout == 'vertical': cols, rows = 1, n
    elif layout == 'horizontal': cols, rows = n, 1
    else: cols = 2; rows = math.ceil(n / 2)
    W = cols * mw + (cols - 1) * gap + 2 * marg + 2 * esp; H = rows * mh + (rows - 1) * gap + 2 * marg + 2 * esp
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, W - 1, H - 1), radius=int(1.1 * y), fill=(0, 0, 0, 255))
    d.rounded_rectangle((esp, esp, W - 1 - esp, H - 1 - esp), radius=int(1.1 * y) - esp, fill=(255, 255, 255, 255))
    pos = []
    for i in range(n):
        c, rr = (i % cols, i // cols) if layout != 'vertical' else (0, i)
        ultimo_sozinho = layout == 'quadrada' and i == n - 1 and n % 2 == 1 and n > 2
        pos.append((esp + marg + c * (mw + gap), esp + marg + rr * (mh + gap), mw * 2 + gap if ultimo_sozinho else mw))
    for b, (x0, y0, w) in zip(blocos, pos):
        if b == 'alto':
            # lupa: ícone com altura 3Y inclinado 30° (cabo para baixo, à direita)
            L = 3 * y; ic = Image.new('RGBA', (L * 2, L * 2), (0, 0, 0, 0)); di = ImageDraw.Draw(ic)
            diam, esp_c, cabo, esp_h = int(1.7 * y), int(1.4 * z), int(1.3 * y), int(2.6 * z)
            cx, cy = L, L - int(0.5 * cabo) - 0  # centro do aro
            cx, cy = L, int(L - (L - diam / 2 - cabo) / 2 - cabo / 2)
            cy = int(L - 1.5 * y + diam / 2)
            di.ellipse((cx - diam // 2, cy - diam // 2, cx + diam // 2, cy + diam // 2), outline=(0, 0, 0, 255), width=esp_c)
            # cabo no prolongamento do raio, saindo do aro para baixo (antes de girar)
            x1, y1 = cx, cy + diam // 2; x2, y2 = cx, y1 + cabo
            di.line((x1, y1, x2, y2), fill=(0, 0, 0, 255), width=esp_h)
            di.ellipse((x2 - esp_h // 2, y2 - esp_h // 2, x2 + esp_h // 2, y2 + esp_h // 2), fill=(0, 0, 0, 255))
            ic = ic.rotate(-30, resample=Image.BICUBIC, center=(cx, cy + 0))
            bb = ic.getbbox(); ic = ic.crop(bb)
            lx = x0 + z; ly = y0 + (mh - ic.size[1]) // 2
            im.alpha_composite(ic, (lx, ly))
            t = texto_img('ALTO EM', f, (0, 0, 0, 255)); im.alpha_composite(t, (x0 + w - 2 * z - t.size[0], y0 + (mh - t.size[1]) // 2))
        else:
            d.rounded_rectangle((x0, y0, x0 + w - 1, y0 + mh - 1), radius=r, fill=(0, 0, 0, 255))
            linhas = NUT[b]; imgs = [texto_img(l, f, (255, 255, 255, 255)) for l in linhas]
            larg = texto_img('ADICIONADO', f, (255, 255, 255, 255)).size[0]; esc = min(1.0, 6.9 * y / larg)   # o mesmo tamanho em todos os blocos, sem encostar nas bordas
            if esc < 1: imgs = [i.resize((int(i.size[0] * esc), int(i.size[1] * esc)), Image.LANCZOS) for i in imgs]
            ent = int(0.35 * y); tot = sum(i.size[1] for i in imgs) + ent * (len(imgs) - 1); ty = y0 + (mh - tot) // 2
            for t in imgs:
                im.alpha_composite(t, (x0 + (w - t.size[0]) // 2, ty)); ty += t.size[1] + ent
    im = im.resize((W // SS, H // SS), Image.LANCZOS); im.save(saida, optimize=True)

if __name__ == '__main__':
    os.makedirs('modelos/lupa', exist_ok=True)
    n = 0
    for k in range(1, 4):
        for comb in itertools.combinations(ORDEM, k):
            for layout in ('vertical', 'quadrada', 'horizontal'):
                gerar(layout, comb, f'modelos/lupa/{layout}-{"+".join(comb)}.png'); n += 1
    print(n, 'imagens geradas')
