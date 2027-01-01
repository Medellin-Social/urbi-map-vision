"""Limpieza de pruebas con base de datos: afiliados/embajadores y todo lo que cuelga de ellos.

Desde la migración 0193 el libro de comisiones, los pagos, los datos fiscales y la aceptación de
términos NO se borran en cascada (borrar un usuario no debe llevarse el dinero que se le debe o ya se le
pagó). Una prueba que crea esos datos tiene que borrarlos en orden: primero lo que depende, al final la
persona y su cuenta.
"""

_USUARIOS = "SELECT id FROM usuarios WHERE email LIKE $1"
_LIBROS = (("afiliado_referido", "afiliado_id", "afiliados"),
           ("embajador_comision", "embajador_id", "embajadores"))


async def borrar_referidores(pool, like: str) -> None:
    """Borra el libro, los pagos, los datos fiscales, las aceptaciones y los perfiles de afiliado/embajador
    de los usuarios cuyo correo cumple `like` (patrón de SQL, por ejemplo 'g11-%'). No borra los usuarios."""
    for tabla, col, persona in _LIBROS:
        donde = (f"{col} IN (SELECT id FROM public.{persona} WHERE usuario_id IN ({_USUARIOS})) "
                 f"OR referido_usuario_id IN ({_USUARIOS})")
        await pool.execute(f"DELETE FROM public.{tabla} WHERE ajusta_id IS NOT NULL AND ({donde})", like)
        await pool.execute(f"DELETE FROM public.{tabla} WHERE {donde}", like)
    await pool.execute(f"DELETE FROM public.referido_liquidacion WHERE usuario_id IN ({_USUARIOS})", like)
    await pool.execute(f"DELETE FROM public.referido_datos_fiscales WHERE usuario_id IN ({_USUARIOS})", like)
    await pool.execute(
        f"DELETE FROM public.programa_terminos_aceptacion WHERE usuario_id IN ({_USUARIOS}) OR email LIKE $1", like)
    for _, _, persona in _LIBROS:
        await pool.execute(f"DELETE FROM public.{persona} WHERE usuario_id IN ({_USUARIOS})", like)
