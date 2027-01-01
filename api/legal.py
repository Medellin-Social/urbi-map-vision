"""Constantes legales compartidas (consentimiento de datos).

Ley 1581/2012 + Decreto 1377/2013: la autorización de tratamiento de datos debe
ser previa, expresa e informada, y debe poder probarse. Guardamos qué versión
del aviso firmó cada usuario; súbela cuando cambie el texto en
/politica-privacidad para que los consentimientos queden auditables.
"""

HABEAS_DATA_VERSION = "2026-11-25"

# Términos del programa de afiliados y de embajadores (/terminos-afiliados, /terminos-embajadores;
# borradores en docs/legal/terminos-programa-*.md). Se guarda con cada aceptación en
# programa_terminos_aceptacion: súbela cuando cambie el texto, y quita el sufijo «borrador»
# cuando el abogado lo apruebe.
TERMINOS_PROGRAMA_VERSION = "2027-01-01-borrador"
