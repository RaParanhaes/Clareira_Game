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
SOURCE = SOURCE.replace('"altura_m": 1.31', '"altura_m": 2.36')
SOURCE = SOURCE.replace('origem_y=ORIGEM_Y, pivo=(TILE // 2, ORIGEM_Y))', 'origem_y=ORIGEM_Y, pivo=(TILE // 2, ORIGEM_Y), ppu=PP.PPU_REF_96)')

palette_hook = """
# elderBear palette: same authored surfaces and geometry as caveBear v4.
MATS.update({
    "pelo_escuro": dict(r=[(57, 37, 30), (43, 31, 27), (31, 25, 23)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.5),
    "pelo": dict(r=[(91, 61, 47), (73, 50, 40), (56, 40, 34)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.4),
    "pelo_claro": dict(r=[(124, 91, 68), (104, 75, 57), (84, 62, 49)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.2),
    "focinho": dict(r=[(105, 72, 53), (86, 59, 45), (69, 49, 39)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.2),
    "mecha": dict(r=[(52, 34, 27), (40, 29, 25)], layer="olhos", w=1.0, dith=0.02, bias=0.0, ao=0.2),
    "prata": dict(r=[(178, 176, 169), (153, 154, 152), (128, 132, 132)], layer="olhos", w=1.0, dith=0.05, bias=0.0, ao=0.15),
    "cicatriz": dict(r=[(209, 190, 158), (185, 163, 131)], layer="olhos", w=1.0, dith=0.0, bias=0.0, ao=0.0),
    "cogumelo": dict(r=[(197, 143, 89), (159, 108, 69)], layer="corpo", w=1.0, dith=0.01, bias=0.0, ao=0.1),
    "runa": dict(r=[(157, 105, 42), (129, 80, 32)], layer="olhos", w=1.0, dith=0.0, bias=0.0, ao=0.0),
    "presa": dict(r=[(230, 216, 186), (195, 180, 147)], layer="olhos", w=1.0, dith=0.0, bias=0.0, ao=0.0),
})
""".strip()
needle = 'CAMADAS = ["sombra_meia", "sombra", "corpo", "olhos"]'
SOURCE = SOURCE.replace(needle, palette_hook + "\n" + needle, 1)
SOURCE = SOURCE.replace('sem_linha=("sombra", "sombra_meia", "olho_ambar", "brilho", "mecha", "rim")', 'sem_linha=("sombra", "sombra_meia", "olho_ambar", "brilho", "mecha", "rim", "prata", "cicatriz", "runa")')

props_hook = """
# Thick shoulder/neck mantle; body-linked so every approved animation keeps its pose.
add("juba_centro", "corpo", "pelo_escuro", 8, elipsoide((0.0, -0.36, 0.99), 0.30, 0.20, 0.27, 2))
for i, (x, z) in enumerate(((-0.28, 0.95), (-0.23, 1.12), (0.23, 1.12), (0.28, 0.95), (-0.16, 1.25), (0.16, 1.25))):
    add("juba_tufo%d" % i, "corpo", "pelo", 8,
        tubo_afinado((x, -0.35, z), (x * 1.12, -0.39, z + 0.065), 0.065, 0.008, 6))

# Silver locks are separated strands across the upper back, never a pale muzzle/chest patch.
for i, (x, y, z) in enumerate(((-0.04, -0.25, 1.13), (0.04, -0.17, 1.19), (-0.04, -0.09, 1.23), (0.04, -0.01, 1.25), (-0.04, 0.07, 1.22), (0.04, 0.15, 1.18))):
    add("grisalho_dorso%d" % i, "corpo", "prata", 1,
        elipsoide((x, y, z), 0.055, 0.010, 0.008, 1))

# Four larger mushrooms remain attached to the original hump.
for i, (x, y, z, r) in enumerate(((-0.18, 0.10, 1.12, 0.027), (-0.06, 0.14, 1.15, 0.027), (0.06, 0.14, 1.15, 0.027), (0.18, 0.10, 1.12, 0.027))):
    add("cogumelo_haste%d" % i, "corpo", "cogumelo", 8,
        elipsoide((x, y, z + r * 0.08), r * 0.18, r * 0.18, r * 0.20, 1))
    add("cogumelo_chapeu%d" % i, "corpo", "cogumelo", 8,
        elipsoide((x, y, z + r * 0.22), r * 0.72, r * 0.68, r * 0.24, 1))

# Moss clumps sit on top of the larger hump.
for i, (x, y, z, r) in enumerate(((-0.14, -0.06, 1.20, 0.047), (0.0, 0.03, 1.24, 0.050), (0.13, 0.11, 1.20, 0.043))):
    add("musgo_anciao%d" % i, "corpo", "musgo", 8,
        elipsoide((x, y, z), r, r * 0.85, r * 0.35, 1))

# Three readable pale cuts across the left shoulder.
for i in range(3):
    add("cicatriz_ombro%d" % i, "corpo", "cicatriz", 10 + i,
        tubo_afinado((-0.31 + i * 0.045, -0.31, 1.01 - i * 0.035), (-0.25 + i * 0.045, -0.34, 1.07 - i * 0.035), 0.012, 0.009, 5))

# Three embedded amber runestones, matte palette colors only (no emission).
for i, (x, y, z) in enumerate(((-0.14, 0.18, 1.14), (0.00, 0.21, 1.16), (0.14, 0.18, 1.14))):
    add("runa_dorso%d" % i, "corpo", "runa", 11,
        elipsoide((x, y, z), 0.048, 0.050, 0.036, 0))

for i, (x, z) in enumerate(((-0.105, 1.045), (0.105, 1.045), (-0.10, 0.985), (0.10, 0.985))):
    add("grisalho_focinho%d" % i, "corpo", "prata", 8 + i,
        elipsoide((x, -0.90, z), 0.009, 0.012, 0.018, 1), "cabeca")
for lado in (-1, 1):
    add("presa_%s" % lado, "olhos", "presa", 12 + (lado > 0), elipsoide((lado * 0.075, -0.885, 0.935), 0.022, 0.025, 0.045, 1), "cabeca")

"""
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

# Uniform 1.8x belongs to one Blender root, so the caveBear mesh and rig remain
# untouched. The same root scales the contact shadow exactly once.
root_hook = '''\nRAIZ_URSO = bpy.data.objects.new("elderBear_root_scale_1_8", None)\ncoll.objects.link(RAIZ_URSO)\nRAIZ_URSO.scale = (1.8, 1.8, 1.8)\nfor ob in PARTS:\n    ob.parent = RAIZ_URSO\n'''
SOURCE = SOURCE.replace('# ------------------------------------------------------------------ camera: escala fisica, pe no pivo', root_hook + '\n# ------------------------------------------------------------------ camera: escala fisica, pe no pivo', 1)
SOURCE = SOURCE.replace('pontos.append(tuple(M @ Vector((x, y, z))))', 'pontos.append(tuple((M @ Vector((x, y, z))) * 1.8))')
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
                "(sem espelho); alfa binario; sombra com meia-tinta (xadrez) e nucleo solido.",'''.replace('+', ''), '''    "nota": "mesma malha, rig e poses do caveBear v3 carregados diretamente; escala raiz uniforme 1.8; pelo escuro, juba, mechas prateadas, runas âmbar, cicatrizes e garras longas; atacar2 = 2 quadros de recuo + poses do ataque quadrupede do caveBear com impacto reforcado.",'''.replace('+', ''))

# Fail loudly if upstream caveBear changes the hook points this adapter relies on.
for required in ("elderBear_root_scale_1_8", "grisalho_dorso", "atacar2", "runa_dorso", "juba_centro"):
    if required not in SOURCE:
        raise RuntimeError("hook do elderBear ausente: " + required)
exec(compile(SOURCE, BASE + " [elderBear adapter]", "exec"), {"__name__": "__main__", "__file__": os.path.join(REPO, "art-source", "monsters", "elderBear", "build.py")})
