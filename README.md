# NOT Comunidad Bot 🦥
Código y despliegue desde GitHub; el bot corre en Cloudflare Workers + D1.

1. @BotFather: /newbot. Haz el bot administrador de tu grupo.
2. Cloudflare: crea la base D1 `not-bot` y pega su ID en `wrangler.toml`.
3. Crea un token de API (plantilla "Edit Cloudflare Workers", con permiso D1). En GitHub → Settings → Secrets → Actions: CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID.
4. Sube todo a un repo nuevo (incluida la carpeta `.github`). La Action publica sola.
5. Worker → Settings → Variables: BOT_TOKEN, WEBHOOK_SECRET, ADMIN_KEY (Secret); BOT_NAME, GROUP=@noteligiblexyz (texto).
6. Discord (opcional): crea una app en discord.com/developers, añade el redirect `https://TU-WORKER.workers.dev/discord/callback` y define DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET (Secret) y GUILD_ID.
7. Abre `/setup?key=TU_ADMIN_KEY` una vez.
8. En `web/comunidad.html` cambia TU-WORKER y súbelo a tu sitio.
9. Reparto: tras el 28/02/2027, `/export.csv?key=TU_ADMIN_KEY`.

Nunca subas tokens ni claves al repo.

La verificación de X usa api.fxtwitter.com (gratis, no oficial). Si deja de responder, nadie nuevo podrá verificarse hasta cambiar de servicio.
