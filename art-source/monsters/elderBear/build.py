"""elderBear: renderizador do caveBear v3 aprovado com paleta, props e escala raiz.

A geometria base, as partes articuladas e as poses de parado/andar/atacar/morrer
são carregadas diretamente de caveBear/build.py. A única pose extra é atacar2:
dois quadros de recuo seguidos pelas seis poses de ataque do caveBear.
"""
import os
import sys

REPO = os.environ["REPO"]
BASE = os.path.join(REPO, "art-source", "monsters", "caveBear", "build.py")
SOURCE = open(BASE, encoding="utf-8").read()

# Preserve the approved generator as the source of truth, overriding only its
# species configuration and the two documented hooks below.
SOURCE = SOURCE.replace('ESPECIE = "caveBear"', 'ESPECIE = "elderBear"')
SOURCE = SOURCE.replace('TILE = int(os.environ.get("TILE", "96"))', 'TILE = int(os.environ.get("TILE", "192"))')
SOURCE = SOURCE.replace('ORIGEM_Y = 78.0', 'ORIGEM_Y = 148.0')
SOURCE = SOURCE.replace('"altura_m": 1.31', '"altura_m": 2.10')
SOURCE = SOURCE.replace('origem_y=ORIGEM_Y, pivo=(TILE // 2, ORIGEM_Y))', 'origem_y=ORIGEM_Y, pivo=(TILE // 2, ORIGEM_Y), ppu=PP.PPU_REF_96)')

palette_hook = '''\n# elderBear palette: same authored surfaces and geometry as caveBear v3.\nMATS.update({\n+    "pelo_escuro": dict(r=[(65, 43, 34), (48, 34, 29), (34, 27, 25)], layer="corpo", w=1.0, dith=0.02, bias=0.0, ao=0.5),\n+    "pelo": dict(r=[(86, 59, 47), (69, 49, 41), (53, 39, 34)], layer="corpo", w=1.0, dith=0.02, bias=0.0, ao=0.4),\n+    "pelo_claro": dict(r=[(137, 120, 100), (112, 101, 88)], layer="corpo", w=1.0, dith=0.02, bias=0.0, ao=0.2),\n+    "focinho": dict(r=[(146, 141, 132), (126, 126, 120), (106, 109, 106)], layer="corpo", w=1.0, dith=0.02, bias=0.0, ao=0.2),\n+    "prata": dict(r=[(166, 164, 158), (143, 144, 142), (119, 123, 124)], layer="corpo", w=1.0, dith=0.02, bias=0.0, ao=0.15),\n+    "cicatriz": dict(r=[(204, 190, 169), (177, 169, 153)], layer="corpo", w=1.0, dith=0.0, bias=0.0, ao=0.0),\n+    "cogumelo": dict(r=[(191, 139, 91), (155, 108, 75)], layer="corpo", w=1.0, dith=0.01, bias=0.0, ao=0.1),\n+    "olho_leitoso": dict(r=[(185, 189, 185), (151, 158, 157)], layer="olhos", w=2.0, dith=0.0, bias=0.0, ao=0.0),\n+    "presa": dict(r=[(221, 209, 187), (188, 181, 166)], layer="olhos", w=1.0, dith=0.0, bias=0.0, ao=0.0),\n+})\n'''.replace('+', '')
needle = 'CAMADAS = ["sombra_meia", "sombra", "corpo", "olhos"]'
SOURCE = SOURCE.replace(needle, palette_hook + needle, 1)

props_hook = '''\n+# Subtle props are attached to the original body/head groups and do not alter its silhouette.\n+for i, (x, y, z) in enumerate(((-0.05, -0.25, 1.32), (0.04, -0.14, 1.29), (-0.04, 0.02, 1.20), (0.035, 0.18, 1.13))):\n+    add("grisalho_dorso%d" % i, "corpo", "prata", 1, elipsoide((x, y, z), 0.025, 0.035, 0.012, 1))\n+for i, (x, z) in enumerate(((-0.13, 0.77), (0.0, 0.70), (0.13, 0.77))):\n+    add("grisalho_peito%d" % i, "corpo", "prata", 8, elipsoide((x, -0.55, z), 0.035, 0.022, 0.045, 1))\n+for i, (x, y, z, r) in enumerate(((-0.17, -0.25, 1.31, 0.028), (-0.05, -0.13, 1.30, 0.025), (0.08, 0.01, 1.22, 0.027), (0.17, 0.17, 1.14, 0.024))):\n+    add("cogumelo_haste%d" % i, "corpo", "cogumelo", 8, elipsoide((x, y, z + r * 0.2), r * 0.20, r * 0.20, r * 0.48, 1))\n+    add("cogumelo_chapeu%d" % i, "corpo", "cogumelo", 8, elipsoide((x, y, z + r * 0.65), r * 0.62, r * 0.60, r * 0.24, 1))\n+add("cicatriz_focinho", "corpo", "cicatriz", 8, elipsoide((0.065, -0.94, 1.035), 0.010, 0.013, 0.045, 1), "cabeca")\n+for lado in (-1, 1):\n+    add("presa_%s" % lado, "olhos", "presa", 12 + (lado > 0), elipsoide((lado * 0.075, -0.885, 0.935), 0.022, 0.025, 0.045, 1), "cabeca")\n+    if lado < 0:\n+        next(p for p in PARTES if p["nome"] == "olho_ambar_-1")["mat"] = "olho_leitoso"\n+\n+'''.replace('\n+', '\n')
pose_needle = '# ------------------------------------------------------------------ poses (locais; base no z = 0)'
SOURCE = SOURCE.replace(pose_needle, props_hook + pose_needle, 1)

# Add elderBear's second quadruped attack, mapping frames 2..7 one-for-one to
# the approved caveBear attack and using a stronger advance at impact.
SOURCE = SOURCE.replace(
    'ANIMS = {"parado": (4, 4, True), "andar": (6, 10, True), "atacar": (6, 12, False), "morrer": (6, 10, False)}',
    'ANIMS = {"parado": (4, 4, True), "andar": (6, 10, True), "atacar": (6, 12, False), "atacar2": (8, 12, False), "morrer": (6, 10, False)}')
SOURCE = SOURCE.replace('GOLPE_QUADRO = {"atacar": 2}', 'GOLPE_QUADRO = {"atacar": 2, "atacar2": 4}')
SOURCE = SOURCE.replace('''    if anim == "atacar":
        return T((0, AVANCO_ATAQUE[f], 0))'''.replace('+', ''), '''    if anim == "atacar2":
        return T((0, (0.045, 0.020)[f], 0)) if f < 2 else T((0, AVANCO_ATAQUE[f - 2] * (1.7 if f == 4 else 1.25), 0))
    if anim == "atacar":
        return T((0, AVANCO_ATAQUE[f], 0))'''.replace('+', ''))
SOURCE = SOURCE.replace('''    if anim == "atacar":
        return CABECA_ATAQUE[f]
    return CABECA_MORTE[f]'''.replace('+', ''), '''    if anim == "atacar2":
        return CABECA_ATAQUE[0] if f < 2 else CABECA_ATAQUE[f - 2]
    if anim == "atacar":
        return CABECA_ATAQUE[f]
    return CABECA_MORTE[f]'''.replace('+', ''))
SOURCE = SOURCE.replace('''    if anim == "atacar" and p["dianteira"]:
        return ANGULO_PATA_ATAQUE[f] if p["H"][0] > 0 else ANGULO_PATA_ATAQUE[f] * 0.6
    return 0.0'''.replace('+', ''), '''    if anim == "atacar2" and p["dianteira"]:
        return 0.0 if f < 2 else ANGULO_PATA_ATAQUE[f - 2]
    if anim == "atacar" and p["dianteira"]:
        return ANGULO_PATA_ATAQUE[f] if p["H"][0] > 0 else ANGULO_PATA_ATAQUE[f] * 0.6
    return 0.0'''.replace('+', ''))

# Uniform 1.6x belongs to one Blender root, so the caveBear mesh and rig remain
# untouched. The same root scales the contact shadow exactly once.
root_hook = '''\nRAIZ_URSO = bpy.data.objects.new("elderBear_root_scale_1_6", None)\ncoll.objects.link(RAIZ_URSO)\nRAIZ_URSO.scale = (1.6, 1.6, 1.6)\nfor ob in PARTS:\n    ob.parent = RAIZ_URSO\n'''
SOURCE = SOURCE.replace('# ------------------------------------------------------------------ camera: escala fisica, pe no pivo', root_hook + '\n# ------------------------------------------------------------------ camera: escala fisica, pe no pivo', 1)
SOURCE = SOURCE.replace('pontos.append(tuple(M @ Vector((x, y, z))))', 'pontos.append(tuple((M @ Vector((x, y, z))) * 1.6))')
SOURCE = SOURCE.replace('ob.matrix_world = Matrix.Rotation(yaw, 4, "Z") @ M', 'ob.matrix_basis = Matrix.Rotation(yaw, 4, "Z") @ M')
SOURCE = SOURCE.replace('''    nf, fps, loop = ANIMS[anim]
    linhas = []'''.replace('+', ''), '''    nf, fps, loop = ANIMS[anim]
    linhas = []'''.replace('+', ''))

# Remap attacking limbs for the appended two preparation frames. The original
# attacking animation itself remains byte-for-byte the caveBear pose sequence.
SOURCE = SOURCE.replace('''    for p in PARTES:
        if p["tipo"] == "fixo":'''.replace('+', ''), '''    if anim == "atacar2":
        f = max(0, f - 2)
        anim = "atacar"
    for p in PARTES:
        if p["tipo"] == "fixo":'''.replace('+', ''))
SOURCE = SOURCE.replace('''    "nota": "urso robusto com tronco voxel-remesh, olho ambar projetado sem emissao, focinho creme, garras e musgo; 8 direcoes renderizadas "
                "(sem espelho); alfa binario; sombra com meia-tinta (xadrez) e nucleo solido.",'''.replace('+', ''), '''    "nota": "mesma malha, rig e poses do caveBear v3 carregados diretamente; escala raiz uniforme 1.6; paleta envelhecida grisalha, pequenos props; atacar2 = 2 quadros de recuo + poses do ataque quadrupede do caveBear com impacto reforcado.",'''.replace('+', ''))

# Fail loudly if upstream caveBear changes the hook points this adapter relies on.
for required in ("elderBear_root_scale_1_6", "grisalho_dorso", "atacar2", "cogumelo_haste"):
    if required not in SOURCE:
        raise RuntimeError("hook do elderBear ausente: " + required)
exec(compile(SOURCE, BASE + " [elderBear adapter]", "exec"), {"__name__": "__main__", "__file__": os.path.join(REPO, "art-source", "monsters", "elderBear", "build.py")})
