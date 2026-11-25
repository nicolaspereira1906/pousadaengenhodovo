import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from build import noticia_ok  # noqa: E402

assert noticia_ok("Monte Verde prepara 'Natal nas Montanhas' com atrações itinerantes")
assert noticia_ok("Festival de inverno em Camanducaia tem shows gratuitos")
assert not noticia_ok("Resultado das eleições 2026 em Camanducaia (MG): como foi a votação no 2º turno")
assert not noticia_ok("Mulher é encontrada morta com tiro em casa, em Camanducaia")
assert not noticia_ok("Lula vence em Santa Bárbara do Monte Verde")
assert not noticia_ok("Show em Belo Horizonte")
assert not noticia_ok("Mulher natural de Camanducaia é encontrada esquartejada em São Paulo")
assert not noticia_ok("Informação sobre assalto à agência do Banco do Brasil em Camanducaia")
# só entra o que é claramente de turismo
assert not noticia_ok("Incêndio destrói pousada em Monte Verde")
assert not noticia_ok("Corpo é achado em estrada de Camanducaia")
assert not noticia_ok("Surto de dengue em Camanducaia preocupa moradores")
assert not noticia_ok("Câmara de Camanducaia vota projeto nesta sexta-feira")
assert not noticia_ok("Turista desaparece em trilha de Monte Verde")
assert noticia_ok("Monte Verde suspende taxa ambiental; saiba o que muda para os turistas")
assert noticia_ok("Baixa temporada permite explorar Monte Verde com mais tranquilidade")
assert noticia_ok("Feira de artesanato anima o fim de semana em Camanducaia")
print("ok")
