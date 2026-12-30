// src/commands: replies to slash commands and buttons, other than the settings ones in settings.js
export default {
  'Manage this role in Discord server settings. I only add and remove people on a TO role I made, while it has no Discord permissions.':
    'Gestiona este rol en los ajustes del servidor de Discord. Solo agrego y quito gente en un rol de TO que hice yo, mientras no tenga permisos de Discord.',
  // feedback.js
  'Write what you want to say in `message:`.': 'Escribe lo que quieres decir en `message:`.',
  'That\'s {0} in a day, which is the most the bot takes. Try again tomorrow.': 'Ya van {0} en un día, que es lo máximo que recibe el bot. Prueba de nuevo mañana.',
  'Sent to whoever runs the bot, with your name on it. Thanks.': 'Enviado a quien maneja el bot, con tu nombre. Gracias.',
  // pause.js
  'pause the bot': 'pausar el bot',
  'Pick everything, automatic posts only or resume.': 'Elige todo, solo publicaciones automáticas o reanudar.',
  'Nothing is paused.': 'No hay nada en pausa.',
  'Back on. Posts that came due while it was paused stay skipped.': 'De vuelta. Lo que tocaba publicar durante la pausa se queda sin publicar.',
  'Paused in this server. Commands and automatic posts are off.': 'En pausa en este servidor. Los comandos y las publicaciones automáticas están apagados.',
  'Automatic posts are paused in this server. Commands still work.': 'Las publicaciones automáticas están en pausa en este servidor. Los comandos siguen funcionando.',
  'It comes back on its own <t:{0}:R>, or sooner with `/t-o pause what:Resume`.': 'Vuelve solo <t:{0}:R>, o antes con `/t-o pause what:Resume`.',
  '`/t-o pause what:Resume` turns it back on.': '`/t-o pause what:Resume` lo reanuda.',
  'The bot is paused in this server until <t:{0}:f>. A TO or anyone with Manage Server can turn it back on with `/t-o pause`.':
    'El bot está en pausa en este servidor hasta <t:{0}:f>. Un TO o alguien con Gestionar servidor puede reanudarlo con `/t-o pause`.',
  'The bot is paused in this server. A TO or anyone with Manage Server can turn it back on with `/t-o pause`.':
    'El bot está en pausa en este servidor. Un TO o alguien con Gestionar servidor puede reanudarlo con `/t-o pause`.',
  'Fun posts are taking a breather. Try again <t:{0}:R>.': 'Las publicaciones divertidas están descansando. Prueba de nuevo <t:{0}:R>.',
  'Pick a staff role that members can\'t give themselves.': 'Elige un rol del equipo que los miembros no puedan darse solos.',
  // shared.js: failureMessage
  'start.gg turned down the bot\'s API token, so nothing from start.gg works until whoever runs the bot makes a new one.':
    'start.gg rechazó el token de API del bot, así que nada de start.gg funciona hasta que quien maneja el bot cree uno nuevo.',
  'start.gg has been down since <t:{0}:R>, so anything that needs it can\'t run right now. The bot is fine and picks back up on its own once start.gg answers. `/sama-status` shows if it\'s still down.':
    'start.gg está caído desde <t:{0}:R>, así que nada que lo necesite puede funcionar ahora. El bot está bien y retoma solo cuando start.gg responda. `/sama-status` muestra si sigue caído.',
  '{0} is limiting how fast the bot can ask right now. Try again in a minute.':
    '{0} está limitando qué tan rápido puede preguntar el bot. Vuelve a intentarlo en un minuto.',
  '{0} didn\'t answer in time. Try again in a minute.': '{0} no respondió a tiempo. Vuelve a intentarlo en un minuto.',
  '{0} is having trouble right now. Try again in a few minutes.': '{0} está teniendo problemas. Vuelve a intentarlo en unos minutos.',
  'Couldn\'t get that from {0} right now. Try again in a minute.': 'No pude obtener eso de {0} ahora. Vuelve a intentarlo en un minuto.',
  'Discord says I\'m missing a permission for that. A server admin can check my role, in server settings and on this channel.':
    'Discord dice que me falta un permiso para eso. Un admin del servidor puede revisar mi rol, en los ajustes del servidor y en este canal.',
  'Discord says I can\'t see what that needs. A server admin can check that my role can view this channel.':
    'Discord dice que no puedo ver lo que eso necesita. Un admin del servidor puede revisar que mi rol pueda ver este canal.',
  'That person isn\'t in this server anymore.': 'Esa persona ya no está en este servidor.',
  'Discord didn\'t let me do that just now. Try again in a minute.': 'Discord no me dejó hacer eso ahora. Vuelve a intentarlo en un minuto.',
  'Discord is having trouble right now. Try again in a few minutes.': 'Discord está teniendo problemas. Vuelve a intentarlo en unos minutos.',
  'Something went wrong in the bot itself, not start.gg or Discord. It\'s in the bot\'s logs.':
    'Algo falló en el propio bot, no en start.gg ni en Discord. Quedó en los logs del bot.',
  // shared.js: late answers, report buttons, parseSince, countdown, lookups
  '<@{0}> here\'s your {1}.': '<@{0}> aquí tienes tu {1}.',
  'Full report': 'Informe completo',
  'H2H vs {0}': 'H2H vs {0}',
  'Couldn\'t read `{0}` as a date. Use YYYY-MM-DD, like 2026-01-01.': 'No pude leer `{0}` como fecha. Usa AAAA-MM-DD, como 2026-01-01.',
  '**{0}** · {1} of {2} start.gg requests done, about {3} left\n-# start.gg allows 80 requests a minute, so the first look takes a while. Asking again in the next few hours is quick':
    '**{0}** · {1} de {2} consultas a start.gg listas, faltan unos {3}\n-# start.gg permite 80 consultas por minuto, así que la primera vez tarda. Volver a preguntar en las próximas horas es rápido',
  ' Did you mean **{0}**?': ' ¿Quisiste decir **{0}**?',
  'You aren\'t tracked. `/player-track add` tracks you.': 'No te sigo. `/player-track add` te agrega.',
  'Only tracked or linked players can be picked. Connect Discord on start.gg.':
    'Solo se puede elegir a jugadores seguidos o vinculados. Conecta Discord en start.gg.',
  'Only tracked players can be picked here. `/player-track list` shows who\'s tracked.':
    'Aquí solo se puede elegir a jugadores seguidos. `/player-track list` muestra a quién sigo.',
  'Pick a player, or connect Discord on start.gg and look up your profile with `/profile player:`.':
    'Elige un jugador, o conecta Discord en start.gg y busca tu perfil con `/profile player:`.',
  'Nobody tracked goes by `{0}`.{1}': 'No sigo a nadie llamado `{0}`.{1}',
  'Nobody tracked or linked goes by `{0}`.{1}': 'No hay nadie seguido ni vinculado llamado `{0}`.{1}',
  'Couldn\'t find a start.gg player for `{0}`. Use their profile link, like start.gg/user/abcd1234.':
    'No encontré un jugador de start.gg para `{0}`. Usa el enlace de su perfil, como start.gg/user/abcd1234.',
  ' Pick a tracked or linked player, or use a profile link or ID like start.gg/user/abcd1234.':
    ' Elige un jugador seguido o vinculado, o usa un enlace o ID de perfil como start.gg/user/abcd1234.',
  'Couldn\'t find a start.gg player for `{0}`.{1}': 'No encontré un jugador de start.gg para `{0}`.{1}',
  // confirm.js
  Cancel: 'Cancelar',
  Undo: 'Deshacer',
  'That button doesn\'t work anymore.': 'Ese botón ya no funciona.',
  'Only whoever ran `{0}` can press this.': 'Solo quien usó `{0}` puede presionar esto.',
  'You\'re not a TO anymore, so this change won\'t go through. Run the command again if you get it back.':
    'Ya no eres TO, así que este cambio no se aplicará. Ejecuta el comando de nuevo si recuperas el rol.',
  'You\'re not a TO anymore. If you get the role back before the minute is up, press Undo again.':
    'Ya no eres TO. Si recuperas el rol antes de que pase el minuto, vuelve a pulsar Deshacer.',
  'Already on it, one press is enough.': 'Ya estoy en eso, con presionar una vez basta.',
  // turns.js
  'You have {0} commands going already. Try again once one is done.': 'Ya tienes {0} comandos en curso. Vuelve a intentarlo cuando termine uno.',
  'start.gg is backed up right now, try again in a minute.': 'start.gg está saturado ahora, vuelve a intentarlo en un minuto.',
  ', which has about {0} left': ', al que le faltan unos {0}',
  '-# Results from {0}. Run it again for anything newer.': '-# Resultados de {0}. Vuelve a usarlo para ver lo más nuevo.',
  '**Queued** behind your {0}{1}. This one starts when it\'s done.': '**En cola** detrás de tu {0}{1}. Este empieza cuando termine.',
  // index.js: buttons, autocomplete
  '{0}The button press expired before I could answer. Retrying /{1} now.':
    '{0}El botón expiró antes de que pudiera responder. Reintentando /{1} ahora.',
  'That button doesn\'t work anymore, run the command again.': 'Ese botón ya no funciona, usa el comando otra vez.',
  'Couldn\'t find a start.gg account for that player. Run `/{0}` again.': 'No encontré una cuenta de start.gg para ese jugador. Usa `/{0}` otra vez.',
  'Start.gg is already working on that one. The full report swaps in when it\'s done.':
    'start.gg ya está trabajando en eso. El informe completo aparece cuando termine.',
  '{0} (linked)': '{0} (vinculado)',
  'Nobody tracked matches "{0}"': 'Ningún jugador seguido coincide con "{0}"',
  'Nobody tracked or linked matches "{0}", /player-track add them first': 'Nadie seguido ni vinculado coincide con "{0}", agrégalo con /player-track add primero',
  'Nobody is tracked yet, /player-track add someone first': 'Todavía no sigo a nadie, agrega a alguien con /player-track add primero',
  // players.js: track add and remove, cleanup, link, profile, recent, run
  '{0}\'s start.gg has a different Discord connected.': 'El start.gg de {0} tiene otro Discord conectado.',
  'If {0} is you, connect this Discord on your start.gg first.': 'Si {0} eres tú, conecta este Discord en tu start.gg primero.',
  'Only TOs can track someone else. {0}': 'Solo los TOs pueden seguir a otra persona. {0}',
  'Already tracking {0}.': 'Ya sigo a {0}.',
  'untrack someone else. Leave out `player` to untrack yourself': 'dejar de seguir a otra persona. Deja `player` vacío para quitarte tú',
  'track someone else. Leave out `user` to track yourself': 'seguir a otra persona. Deja `user` vacío para agregarte tú',
  'Pick either `user` or `profile`, not both.': 'Elige `user` o `profile`, no los dos.',
  'Couldn\'t find a start.gg with {0}\'s Discord connected. Use `profile:` with their start.gg link, or ask them to connect Discord on start.gg.':
    'No encontré un start.gg con el Discord de {0} conectado. Usa `profile:` con su enlace de start.gg o pídele que conecte Discord en start.gg.',
  'Stop tracking': 'Dejar de seguir',
  'Stop tracking {0}? Their set result and stream alert settings go with them.':
    '¿Dejar de seguir a {0}? Sus ajustes de resultados de sets y avisos de stream se van con él.',
  'They aren\'t tracked anymore.': 'Ya no lo sigo.',
  'Stopped tracking {0}.': 'Dejé de seguir a {0}.',
  'Still tracking {0}.': 'Sigo siguiendo a {0}.',
  '{0} is already tracked again.': 'Ya volví a seguir a {0}.',
  'Tracking {0} again, with the same settings as before.': 'Vuelvo a seguir a {0}, con los mismos ajustes de antes.',
  'Too late to undo. Use `/player-track add` to track them again.':
    'Ya es tarde para deshacer. Usa `/player-track add` para volver a seguirlo.',
  'clean up the track list': 'limpiar la lista de seguidos',
  '\n-# 1 player has no Discord on start.gg and stays. `no_discord:True` untracks them too':
    '\n-# 1 jugador no tiene Discord en start.gg y se queda. `no_discord:True` también lo quita',
  '\n-# {0} players have no Discord on start.gg and stay. `no_discord:True` untracks them too':
    '\n-# {0} jugadores no tienen Discord en start.gg y se quedan. `no_discord:True` también los quita',
  'Everyone tracked has their start.gg Discord in this server.{0}': 'Todos los que sigo tienen su Discord de start.gg en este servidor.{0}',
  '{0} more': '{0} más',
  'Untrack {0} whose start.gg Discord isn\'t in this server? {1}.{2}':
    '¿Dejar de seguir a {0} cuyo Discord de start.gg no está en este servidor? {1}.{2}',
  'Untrack {0} whose start.gg Discord isn\'t in this server or who have none? {1}.{2}':
    '¿Dejar de seguir a {0} cuyo Discord de start.gg no está en este servidor o que no tienen? {1}.{2}',
  'Untrack them': 'Dejar de seguirlos',
  'That button doesn\'t work anymore. Run `/t-o cleanup` again.': 'Ese botón ya no funciona. Usa `/t-o cleanup` otra vez.',
  'Untracked {0}.': 'Dejé de seguir a {0}.',
  'Everyone stays tracked.': 'Sigo siguiendo a todos.',
  'Too late to undo. `/player-track add` anyone you want back.': 'Ya es tarde para deshacer. Agrega con `/player-track add` a quien quieras de vuelta.',
  'Couldn\'t find a start.gg with this Discord connected among the accounts I\'ve seen. Connect it on your start.gg profile if you haven\'t, then run `/player-track add` with your profile link, like start.gg/user/abcd1234.':
    'No encontré un start.gg con este Discord conectado entre las cuentas que he visto. Conéctalo en tu perfil de start.gg si no lo has hecho y usa `/player-track add` con el enlace de tu perfil, como start.gg/user/abcd1234.',
  'Bots don\'t have start.gg accounts.': 'Los bots no tienen cuentas de start.gg.',
  'No sets found.': 'No encontré sets.',
  '{0} has no current tournament run on start.gg.': '{0} no tiene un torneo en curso en start.gg.',
  'I couldn\'t change the {0} role for {1}, so their reg reminder pings don\'t match their setting. That needs Manage Roles and my role above it.':
    'No pude cambiar el rol {0} de {1}, así que sus menciones de recordatorios de inscripción no coinciden con su ajuste. Necesito Gestionar roles y que mi rol esté por encima.',
  // to.js
  'Only TOs can {0}.': 'Solo los TOs pueden {0}.',
  'edit the socials': 'editar las redes',
  'Bots can\'t be TOs.': 'Los bots no pueden ser TOs.',
  'add TOs': 'agregar TOs',
  '{0} is already a TO.': '{0} ya es TO.',
  'I couldn\'t give {0} the TO role. That needs Manage Roles, with my role above TO.':
    'No pude darle el rol TO a {0}. Eso necesita Gestionar roles, con mi rol por encima de TO.',
  '{0} is a TO now. {1}': '{0} ya es TO. {1}',
  'TOs can control automatic messages, track, untrack, set pings for anyone, take anyone off the Slippi watchlist, and use `/t-o tournament` and `/t-o cleanup`.':
    'Los TOs manejan las publicaciones automáticas, siguen y dejan de seguir, cambian los pings de cualquiera, quitan a cualquiera de la lista de Slippi y usan `/t-o tournament` y `/t-o cleanup`.',
  'You need Manage Server permission to set the TO role.': 'Necesitas el permiso Gestionar servidor para elegir el rol TO.',
  '{0} is the TO role now.': '{0} ahora es el rol TO.',
  'remove TOs': 'quitar TOs',
  '{0} isn\'t a TO.': '{0} no es TO.',
  '{0} is the last known TO. Add another TO first, or have someone with Manage Server set the TO role.':
    '{0} es el último TO conocido. Agrega otro TO primero, o pide a alguien con Gestionar servidor que elija el rol TO.',
  'I couldn\'t take the TO role off {0}. That needs Manage Roles, with my role above TO.':
    'No pude quitarle el rol TO a {0}. Eso necesita Gestionar roles, con mi rol por encima de TO.',
  '{0} isn\'t a TO anymore.': '{0} ya no es TO.',
  'You need Manage Server permission to set the matchmaking roles.': 'Necesitas el permiso Gestionar servidor para elegir los roles de matchmaking.',
  'Pick Ultimate or Melee for game:.': 'Elige Ultimate o Melee en game:.',
  'Using {0} for {1} matchmaking pings now.': 'Usando {0} para los pings de matchmaking de {1}.',
  'You need Manage Server permission to set the reg reminders role.': 'Necesitas el permiso Gestionar servidor para elegir el rol de recordatorios.',
  'Using {0} for reg reminder pings now.': 'Usando {0} para los pings de recordatorios.',
  'Ask something, like "how often did Tea attend" or "how do I beat Snake".': 'Pregunta algo, como "cuántas veces fue Tea" o "cómo le gano a Snake".',
  'I\'m an AI, and beyond that I don\'t answer that. `/help` lists what I can do, or try `/ask-me` with a Smash question.': 'Soy una IA, y más allá de eso no respondo eso. `/help` muestra lo que puedo hacer, o prueba `/ask-me` con una pregunta de Smash.',
  'Ask me with your question after the ping, like "@Sama-tracker how often did Tea attend"': 'Mencióname con tu pregunta después del ping, como "@Sama-tracker cuántas veces fue Tea"',
  'You already have several questions queued. Let one finish before sending another.': 'Ya hay varias preguntas en espera. Deja que termine una antes de enviar otra.',
  'Your question is queued. Position: {0}.': 'Tu pregunta está en espera. Posición: {0}.',
  'Sama-tracker is typing...': 'Sama-tracker está escribiendo...',
  'Error code 67.': 'Código de error 67.',
  'The bot has used up its AI budget for today. Try again tomorrow.': 'El bot ya gastó su presupuesto de IA de hoy. Vuelve a intentarlo mañana.',
  '-# The bot has used up its AI budget for today, so this one stays in English. Try again tomorrow.':
    '-# El bot ya gastó su presupuesto de IA de hoy, así que esta respuesta se queda en inglés. Vuelve a intentarlo mañana.',
  'You\'ve used up your AI questions for today. Try again tomorrow.': 'Ya usaste tus preguntas de IA de hoy. Vuelve a intentarlo mañana.',
  'sam.ai questions through the bot are used up for today. Try again tomorrow.': 'Las preguntas a sam.ai por el bot se acabaron por hoy. Vuelve a intentarlo mañana.',
  'I couldn\'t finish that answer. Please try again, or use `/help` for bot commands.': 'No pude terminar esa respuesta. Vuelve a intentarlo o usa `/help` para ver los comandos del bot.',
  '{0}{1}: {2} recorded tournaments, {3} bracket wins, best placement {4}; sets {5}-{6}; scored games {7}-{8}.': '{0}{1}: {2} torneos registrados, {3} brackets ganados, mejor puesto {4}; sets {5}-{6}; juegos con marcador {7}-{8}.',
  'Pick a non-staff role below my role, not a managed role or @everyone. People can give themselves this role.': 'Elige un rol sin permisos de moderación y debajo del mío, no uno administrado ni @everyone. Cualquiera puede darse este rol.',
  'Make this role mentionable in Discord first, then select it again.': 'Primero permite que se mencione este rol en Discord y luego selecciónalo otra vez.',
  'This server already tracks {0} players, the most one server can. Stop tracking someone first, or ask for more in the support server: {1}': 'Este servidor ya sigue a {0} jugadores, el máximo por servidor. Deja de seguir a alguien primero o pide más en el servidor de soporte: {1}',
  'This server already has {0} people on the Slippi watchlist, the most one server can. Take someone off first, or ask for more in the support server: {1}': 'Este servidor ya tiene a {0} personas en la lista de Slippi, el máximo por servidor. Quita a alguien primero o pide más en el servidor de soporte: {1}',
  '{0} has more than {1} people, the most this server can look up. Ask for more in the support server: {2}': '{0} tiene más de {1} personas, el máximo que este servidor puede consultar. Pide más en el servidor de soporte: {2}',
  // tournaments.js
  'This server already has {0} upcoming Discord events from me, the most one server can. Make another once one starts, or ask for more in the support server: {1}': 'Este servidor ya tiene {0} próximos eventos de Discord creados por mí, el máximo por servidor. Crea otro cuando empiece alguno o pide más en el servidor de soporte: {1}',
  'This server already tracks {0} tournaments that aren\'t over, the most one server can. Stop tracking one first, or ask for more in the support server: {1}': 'Este servidor ya sigue {0} torneos que no han terminado, el máximo por servidor. Deja de seguir uno primero o pide más en el servidor de soporte: {1}',
  '{0} has an event with more than {1} people in it, the most this server can track. Ask for more in the support server: {2}': '{0} tiene un evento con más de {1} personas, el máximo que este servidor puede seguir. Pide más en el servidor de soporte: {2}',
  'Match calls': 'Llamados de partida',
  'Threads can\'t be started in <#{0}>, so its sets, stream alerts, match calls and next opponents post there instead.':
    'No se pueden abrir hilos en <#{0}>, así que sus sets, avisos de stream, llamados de partida y próximos rivales se publican ahí directamente.',
  'I need {0} in <#{1}> to start its thread. Until then its sets, stream alerts, match calls and next opponents post there instead.':
    'Necesito {0} en <#{1}> para abrir su hilo. Hasta entonces, sus sets, avisos de stream, llamados de partida y próximos rivales se publican ahí directamente.',
  'Tracking {0}.': 'Sigo {0}.',
  'No reg reminders.': 'Sin recordatorios de inscripción.',
  'Registration is closed, so no reg reminders.': 'La inscripción está cerrada, así que no hay recordatorios.',
  'Registration ends <t:{0}:R>, sending the last call now.': 'La inscripción cierra <t:{0}:R>, mando el último aviso ahora.',
  'Everyone with `/notification-settings registration` on gets pinged {0} before registration ends, starting <t:{1}:R>.':
    'Quienes tengan `/notification-settings registration` activado reciben un ping {0} antes de que cierre la inscripción, empezando <t:{1}:R>.',
  'track tournaments': 'seguir torneos',
  '{0} is already over.': '{0} ya terminó.',
  'stop tracking tournaments': 'dejar de seguir torneos',
  'That tournament isn\'t tracked. `/player-track list` shows the ones that are.': 'No sigo ese torneo. `/player-track list` muestra los que sí.',
  'Stop tracking {0}? Everything it posts stops.': '¿Dejar de seguir {0}? Todo lo que publica se detiene.',
  'Stop tracking {0}? Everything it posts stops, and its Discord event gets cancelled.':
    '¿Dejar de seguir {0}? Todo lo que publica se detiene y su evento de Discord se cancela.',
  'It isn\'t tracked anymore.': 'Ya no lo sigo.',
  // the same replies about a tournament, which takes no personal "a"
  '[tournament] Already tracking {0}.': 'Ya sigo {0}.',
  '[tournament] Stopped tracking {0}.': 'Dejé de seguir {0}.',
  '[tournament] Stopped tracking {0} and cancelled its Discord event.': 'Dejé de seguir {0} y cancelé su evento de Discord.',
  '[tournament] Stopped tracking {0}, but I couldn\'t cancel its Discord event. Check that I have Create Events, and Manage Events if a mod made it, or cancel it in Discord.':
    'Dejé de seguir {0}, pero no pude cancelar su evento de Discord. Revisa que tenga Crear eventos, y Gestionar eventos si lo creó un moderador, o cancélalo en Discord.',
  '[tournament] Still tracking {0}.': 'Sigo siguiendo {0}.',
  '[tournament] {0} is already tracked again.': 'Ya volví a seguir {0}.',
  '[tournament] Tracking {0} again, with the same settings as before.': 'Vuelvo a seguir {0}, con los mismos ajustes de antes.',
  'Too late to undo, it\'s over. `/t-o tournament add` it again.': 'Ya es tarde para deshacer, terminó. Agrégalo otra vez con `/t-o tournament add`.',
  'Too late to undo. `/t-o tournament add` it again.': 'Ya es tarde para deshacer. Agrégalo otra vez con `/t-o tournament add`.',
  '{0} has no start time on start.gg, so Discord can\'t schedule it.':
    '{0} no tiene hora de inicio en start.gg, así que Discord no puede programarlo.',
  '{0} already started <t:{1}:R>. Discord events have to start in the future.':
    '{0} ya empezó <t:{1}:R>. Los eventos de Discord tienen que empezar en el futuro.',
  'Made a Discord event for {0} on <t:{1}:F>: {2}': 'Creé un evento de Discord para {0} el <t:{1}:F>: {2}',
  '{0} already has a Discord event: {1}': '{0} ya tiene un evento de Discord: {1}',
  'make Discord events': 'crear eventos de Discord',
  // registration.js
  'Couldn\'t find a start.gg tournament for `{0}`. Paste its link, like start.gg/tournament/genesis-x.':
    'No encontré un torneo de start.gg para `{0}`. Pega su enlace, como start.gg/tournament/genesis-x.',
  'No tracked tournaments yet, /t-o tournament add one': 'Todavía no sigo ningún torneo, agrega uno con /t-o tournament add',
  'No tournaments to pick yet, paste a start.gg link': 'Todavía no hay torneos para elegir, pega un enlace de start.gg',
  'No tracked tournaments going on right now. Check the other channels if you\'re expecting one.':
    'No hay torneos seguidos en curso ahora. Revisa los otros canales si esperabas uno.',
  'If you were expecting a stream, ask a TO in another channel. `/socials` has the server\'s saved streams.':
    'Si esperabas un stream, pregúntale a un TO en otro canal. `/socials` tiene los streams guardados del servidor.',
  'No tracked tournaments are going on right now. {0}': 'No hay torneos seguidos en curso ahora. {0}',
  'Couldn\'t get stream links from start.gg right now. {0}': 'No pude obtener los enlaces de stream de start.gg ahora. {0}',
  'No stream links on start.gg for {0}. {1}': 'No hay enlaces de stream en start.gg para {0}. {1}',
  'start.gg hides who\'s registered for {0}, so there\'s no list to show.':
    'start.gg oculta quién está inscrito en {0}, así que no hay lista que mostrar.',
  'Bots don\'t need to register.': 'Los bots no necesitan inscribirse.',
  'Already registered.\n-# {0} · {1}': 'Ya está inscrito.\n-# {0} · {1}',
  'Registration for {0} already closed.': 'La inscripción de {0} ya cerró.',
  'Registration for {0} isn\'t open right now.': 'La inscripción de {0} no está abierta ahora.',
  'start.gg hides who\'s registered for {0}, so there\'s no telling if they are. No warning sent.':
    'start.gg oculta quién está inscrito en {0}, así que no hay forma de saber si lo está. No mandé el aviso.',
  '{0} was already warned about {1} <t:{2}:R>. They can be warned again <t:{3}:R>.':
    'A {0} ya se le avisó de {1} <t:{2}:R>. Se le puede volver a avisar <t:{3}:R>.',
  'You\'ve sent {0} registration warnings in the last day, the most anyone but a TO can. You can send another <t:{1}:R>.':
    'Enviaste {0} avisos de inscripción en el último día, el máximo para quien no es TO. Puedes enviar otro <t:{1}:R>.',
  // matchmaking.js
  'Duration is hours to keep the role, {0}-{1}. Leave it out to keep it until you take it off.':
    'La duración son las horas que te quedas con el rol, de {0} a {1}. Déjala vacía para quedártelo hasta que te lo quites.',
  '`/matchmaking search game:{0}` pings it, and so does typing @{1}.': '`/matchmaking search game:{0}` le da ping, y también escribir @{1}.',
  'Took off your **{0}** role, so it won\'t ping you anymore.': 'Te quité el rol **{0}**, así que ya no te llegarán sus pings.',
  'Keeping your **{0}** role for {1}, then it comes off on its own.': 'Te dejo el rol **{0}** por {1}, y después se quita solo.',
  'You have the **{0}** role now, so you\'ll get pinged when someone wants games. {1}':
    'Ya tienes el rol **{0}**, así que te llegará un ping cuando alguien busque partidas. {1}',
  'You have the **{0}** role now for {1}, so you\'ll get pinged when someone wants games. It comes off on its own after that. {2}':
    'Ya tienes el rol **{0}** por {1}, así que te llegará un ping cuando alguien busque partidas. Después se quita solo. {2}',
  'I couldn\'t change your **{0}** role. That needs Manage Roles, with my role above {1}.':
    'No pude cambiar tu rol **{0}**. Eso necesita Gestionar roles, con mi rol por encima de {1}.',
  'Discord didn\'t let me change your **{0}** role just now. Try again in a minute.':
    'Discord no me dejó cambiar tu rol **{0}** ahora. Vuelve a intentarlo en un minuto.',
  'You need the **{0}** role to ping it. `/matchmaking role game:{1}` gives it to you.':
    'Necesitas el rol **{0}** para darle ping. `/matchmaking role game:{1}` te lo da.',
  '**{0}** can\'t be pinged right now. A server admin can turn on "Allow anyone to @mention this role" in its settings.':
    'A **{0}** no se le puede dar ping ahora. Un admin del servidor puede activar "Permitir que cualquiera @mencione este rol" en los ajustes del rol.',
  'Posted your {0} search in <#{1}>.': 'Publiqué tu búsqueda de {0} en <#{1}>.',
  'You pinged **{0}** <t:{1}:R>. You can ping it again <t:{2}:R>, and anyone with the role can still answer that one.':
    'Le diste ping a **{0}** <t:{1}:R>. Puedes volver a darle ping <t:{2}:R>, y cualquiera con el rol todavía puede responder a ese.',
  'I couldn\'t post in <#{0}>. Give me View Channel and Send Messages there, then try again.':
    'No pude publicar en <#{0}>. Dame Ver canal y Enviar mensajes ahí, y vuelve a intentarlo.',
  'The saved {0} channel is gone, so this posted here. A TO can set a new one with `/matchmaking channel`.':
    'El canal guardado de {0} ya no existe, así que se publicó aquí. Un TO puede elegir otro con `/matchmaking channel`.',
  'I couldn\'t post in the saved {0} channel <#{1}> just now, so nothing posted. Try again in a minute. If it stays that way, a TO can set a new one with `/matchmaking channel`.':
    'No pude publicar en el canal guardado de {0} <#{1}> ahora mismo, así que no se publicó nada. Inténtalo de nuevo en un minuto. Si sigue así, un TO puede elegir otro con `/matchmaking channel`.',
  'Posted your search, but I couldn\'t start a thread here. A server admin can turn on **Create Public Threads** and **Send Messages in Threads** for this channel.':
    'Publiqué tu búsqueda, pero no pude abrir un hilo aquí. Un admin del servidor puede activar **Crear hilos públicos** y **Enviar mensajes en hilos** en este canal.',
  '**{0}** searches post in <#{1}>.': 'Las búsquedas de **{0}** se publican en <#{1}>.',
  '**{0}** searches post wherever the command runs.': 'Las búsquedas de **{0}** se publican donde se use el comando.',
  'Pick either a channel or `clear:True`, not both.': 'Elige un canal o `clear:True`, no los dos.',
  'set matchmaking channels': 'elegir canales de matchmaking',
  '**{0}** searches post wherever the command runs now.': 'Ahora las búsquedas de **{0}** se publican donde se use el comando.',
  'Couldn\'t use that channel for **{0}** searches. Pick one in this server.':
    'No puedo usar ese canal para las búsquedas de **{0}**. Elige uno de este servidor.',
  '**{0}** searches need a text channel.': 'Las búsquedas de **{0}** necesitan un canal de texto.',
  'I can\'t post in <#{0}>. Give me View Channel and Send Messages there first.':
    'No puedo publicar en <#{0}>. Dame Ver canal y Enviar mensajes ahí primero.',
  '**{0}** searches will post in <#{1}>.': 'Las búsquedas de **{0}** se publicarán en <#{1}>.',
  // slippi.js
  '**Connect codes:** {0}': '**Códigos de conexión:** {0}',
  'That isn\'t a connect code. Use the one Slippi Launcher shows, like ABCD#123.':
    'Eso no es un código de conexión. Usa el que muestra Slippi Launcher, como ABCD#123.',
  'Add a connect code, like `/slippi add code:ABCD#123`. To find yours automatically, connect Discord on start.gg.':
    'Agrega un código de conexión, como `/slippi add code:ABCD#123`. Para buscar el tuyo automáticamente, conecta Discord en start.gg.',
  'You\'re on the watchlist as {0} ({1}). Only TOs can add someone else. `/slippi remove` takes you off first if your code changed.':
    'Estás en la lista de Slippi como {0} ({1}). Solo los TOs pueden agregar a otra persona. Si cambiaste de código, quítate primero con `/slippi remove`.',
  'Couldn\'t find a connect code on {0}\'s start.gg. It\'s saved when you register for a netplay tournament that asks for one. Use `code:` instead, like `/slippi add code:ABCD#123`.':
    'No encontré un código de conexión en el start.gg de {0}. Se guarda cuando te inscribes en un torneo de netplay que lo pide. Usa `code:`, como `/slippi add code:ABCD#123`.',
  '{0} is already on the Slippi watchlist.': '{0} ya está en la lista de Slippi.',
  'Added {0} to the Slippi watchlist. Their rank changes get posted here.':
    'Agregué a {0} a la lista de Slippi. Sus cambios de rango se publican aquí.',
  'You aren\'t on the Slippi watchlist. Pick someone to take off, if you\'re a TO.':
    'No estás en la lista de Slippi. Si eres TO, elige a quién quitar.',
  'They aren\'t on the Slippi watchlist.{0}': 'No está en la lista de Slippi.{0}',
  ' Pick someone from the list.': ' Elige a alguien de la lista.',
  'take someone else off the watchlist. Leave out `player` to take yourself off':
    'quitar a otra persona de la lista de Slippi. Deja `player` vacío para quitarte tú',
  'Took {0} ({1}) off the Slippi watchlist.': 'Quité a {0} ({1}) de la lista de Slippi.',
  '{0} is already back on the Slippi watchlist.': '{0} ya volvió a la lista de Slippi.',
  'Put {0} ({1}) back on the Slippi watchlist, with the same rank history as before.': 'Volví a poner a {0} ({1}) en la lista de Slippi, con el mismo historial de rango.',
  'Too late to undo. `/slippi add` them again.': 'Ya es tarde para deshacer. Agrégalo otra vez con `/slippi add`.',
  'Nobody on the watchlist goes by that.{0}': 'No hay nadie con ese nombre en la lista de Slippi.{0}',
  ' Pick someone from the list, or type a connect code like ABCD#123.':
    ' Elige a alguien de la lista, o escribe un código de conexión como ABCD#123.',
  'Pick someone, or add your code with `/slippi add code:ABCD#123` so leaving it out finds you.':
    'Elige a alguien, o agrega tu código con `/slippi add code:ABCD#123` para que dejarlo vacío te encuentre.',
  'Couldn\'t find a connect code on {0}\'s start.gg. Add yours with `/slippi add code:ABCD#123` and leaving `player` out finds it after that.':
    'No encontré un código de conexión en el start.gg de {0}. Agrega el tuyo con `/slippi add code:ABCD#123` y después dejar `player` vacío lo encuentra.',
  'Bots don\'t have connect codes.': 'Los bots no tienen código de conexión.',
  'add someone else to the watchlist. Leave out `user` to add yourself':
    'agregar a otra persona a la lista de Slippi. Deja `user` vacío para agregarte tú',
  '{0} isn\'t tracked or linked, so there\'s no start.gg to find a code on. Add theirs with `code:`.':
    '{0} no está seguido ni vinculado, así que no hay start.gg donde buscar su código. Agrega el suyo con `code:`.',
  '{0} is on the watchlist as {1} ({2}). `/slippi remove` takes them off first if their code changed.':
    '{0} está en la lista de Slippi como {1} ({2}). Si cambió de código, quítalo primero con `/slippi remove`.',
  'You\'re on the watchlist as {0} ({1}). `/slippi remove` takes you off first if your code changed.':
    'Estás en la lista de Slippi como {0} ({1}). Si cambiaste de código, quítate primero con `/slippi remove`.',
  '{0} is on the Slippi watchlist as yours now.': '{0} está en la lista de Slippi como tuyo ahora.',
  '{0} is on the Slippi watchlist as {1}\'s now.': '{0} está en la lista de Slippi como el código de {1} ahora.',
  '-# Not tied to anyone, so `/slippi rank` with `player` left out won\'t find them. Add `user:` to say whose code it is.':
    '-# No es de nadie, así que `/slippi rank` con `player` vacío no lo encuentra. Agrega `user:` para decir de quién es el código.',
  'Slippi doesn\'t have {0} ({1}) anymore.': 'Slippi ya no tiene a {0} ({1}).',
  'Slippi has nobody with the code {0}.{1}': 'Slippi no tiene a nadie con el código {0}.{1}',
  'Look up {0}': 'Buscar {0}',
  'Look up {0} on start.gg': 'Buscar {0} en start.gg',
  'Nobody tracked or linked matches "{0}". Paste their start.gg profile link': 'Nadie seguido o vinculado coincide con "{0}". Pega su enlace de perfil de start.gg',
  'Nobody tracked or linked goes by `{0}`. Paste their start.gg profile link or ID, like start.gg/user/abcd1234.':
    'Nadie seguido o vinculado se llama `{0}`. Pega su enlace o ID de perfil de start.gg, como start.gg/user/abcd1234.',
  'Nobody is tracked yet. Paste a start.gg profile link to look anyone up': 'Todavía no sigo a nadie. Pega un enlace de perfil de start.gg para buscar a quien sea',
  'Nobody on the watchlist matches "{0}"': 'Nadie en la lista de Slippi coincide con "{0}"',
  'Nobody on the Slippi watchlist yet, /slippi add someone first':
    'Todavía no hay nadie en la lista de Slippi, agrega a alguien con /slippi add primero',
  // stats.js
  '/scout needs to know who you are on start.gg. Connect Discord on start.gg, then look up your profile with `/profile player:`.':
    '/scout necesita saber quién eres en start.gg. Conecta Discord en start.gg y busca tu perfil con `/profile player:`.',
  'Pick a player by name, a start.gg link or ID, or connect Discord on start.gg and look up your profile with `/profile player:`.':
    'Elige un jugador por nombre, enlace o ID de start.gg, o conecta Discord en start.gg y busca tu perfil con `/profile player:`.',
  'Pick either `opponent` or `user`, not both.': 'Elige `opponent` o `user`, no los dos.',
  'Pick an opponent by name, a start.gg link or ID, or a server member with `user:`.': 'Elige un rival por nombre, enlace o ID de start.gg, o un miembro del servidor con `user:`.',
  'Pick two different players.': 'Elige dos jugadores distintos.',
  'Going through {0}\'s sets': 'Revisando los sets de {0}',
  'Use an opponent\'s profile, not your own.': 'Usa el perfil de un rival, no el tuyo.',
  'Scouting {0}': 'Estudiando a {0}',
  'Full report on its way': 'El informe completo viene en camino',
  'Finding {0} and {1}\'s meetings and odds': 'Buscando los enfrentamientos y las probabilidades de {0} y {1}',
  'Lifetime report on its way': 'El informe histórico viene en camino',
  'Going through {0}\'s doubles': 'Revisando los dobles de {0}',
  'Full doubles report on its way': 'El informe completo de dobles viene en camino',
  'Going through {0}\'s reported characters': 'Revisando los personajes reportados de {0}',
  'Every game on its way': 'Todos los juegos vienen en camino',
  '{0} other games': '{0} juegos más',
  'No characters reported for {0}': 'No hay personajes reportados en {0}',
  'Neither {0} nor {1} has played {2} singles on start.gg.': 'Ni {0} ni {1} han jugado singles de {2} en start.gg.',
  'Neither {0} nor {1} has played {2} singles on start.gg matching those filters.':
    'Ni {0} ni {1} han jugado singles de {2} en start.gg con esos filtros.',
  '{0} hasn\'t played {1} singles on start.gg.': '{0} no ha jugado singles de {1} en start.gg.',
  '{0} hasn\'t played {1} singles on start.gg matching those filters.': '{0} no ha jugado singles de {1} en start.gg con esos filtros.',
  '\n-# Leave out `melee` for Ultimate odds': '\n-# Quita `melee` para ver las probabilidades en Ultimate',
  '\n-# Add `melee:True` for Melee odds': '\n-# Agrega `melee:True` para ver las probabilidades en Melee',
  'Going through {0} and {1}\'s sets': 'Revisando los sets de {0} y {1}',
  'Going through {0} and {1}\'s sets for the full breakdown': 'Revisando los sets de {0} y {1} para el desglose completo',
  'Pick someone else. `/stats` is the one about you.': 'Elige a otra persona. `/stats` es el que habla de ti.',
  'Couldn\'t find a start.gg with {0}\'s Discord connected.\n-# Ask them to connect Discord on start.gg and look up their profile with `/profile player:`. start.gg can\'t be searched by Discord':
    'No encontré un start.gg con el Discord de {0} conectado.\n-# Pídele que conecte Discord en start.gg y busque su perfil con `/profile player:`. start.gg no se puede buscar por Discord',
  'Connect Discord on start.gg, then look up your profile with `/profile player:`.':
    'Conecta Discord en start.gg y busca tu perfil con `/profile player:`.',
  'That\'s your own start.gg.': 'Ese es tu propio start.gg.',
  'Use the bot in <#{0}>.': 'Usa el bot en <#{0}>.',
  'A TO picks the channel with `/t-o auto-posts channel:`.': 'Un TO elige el canal con `/t-o auto-posts channel:`.',
  'Use stat commands in <#{0}>.': 'Usa los comandos de estadísticas en <#{0}>.',
  'A TO picks that channel with `/t-o channels`.': 'Un TO elige ese canal con `/t-o channels`.',
  'This server has no bot channel yet.': 'Este servidor todavía no tiene un canal para el bot.',
  'Someone with Manage Server can set the bot up here: {0}': 'Alguien con el permiso Gestionar servidor puede configurar el bot aquí: {0}',
  'Those posts are off here, so nothing posts yet.': 'Esas publicaciones están apagadas aquí, así que todavía no se publica nada.',
  'A TO turns them on with `/t-o auto-posts`.': 'Un TO las enciende con `/t-o auto-posts`.',
  'Someone with Manage Server can turn them on here: {0}': 'Alguien con el permiso Gestionar servidor puede encenderlas aquí: {0}',
  'A TO picks it with `/t-o auto-posts channel:`.': 'Un TO lo elige con `/t-o auto-posts channel:`.',
  'Couldn\'t find a start.gg with your Discord connected. Connect Discord on start.gg, then paste your link in `/profile player:`.': 'No encontré una cuenta de start.gg con tu Discord conectado. Conecta Discord en start.gg y pega el enlace de tu perfil en `/profile player:`.',
  'Couldn\'t find a start.gg with {0}\'s Discord connected.\n-# Paste their link in `/profile player:`. They need to connect Discord on start.gg for `user:` to find them': 'No encontré una cuenta de start.gg con el Discord de {0} conectado.\n-# Pega el enlace en `/profile player:`. Debe conectar Discord en start.gg para que `user:` pueda encontrarlo',
  'No start.gg found for that member. Paste their profile link or ask them to connect Discord on start.gg.': 'No encontré el start.gg de ese miembro. Pega su enlace de perfil o pídele que conecte Discord en start.gg.',
  'That doesn\'t look like a picture. Pick an image file.': 'Eso no parece una foto. Elige un archivo de imagen.',
  'Ask something, or add a picture.': 'Pregunta algo o agrega una foto.',
  'Talk to sam.ai here: {0}': 'Habla con sam.ai aquí: {0}',
  'That\'s turned off in this server (**{0}**).': 'Eso está apagado en este servidor (**{0}**).',
  'That one only changes on the bot\'s website now, so Discord doesn\'t offer it.': 'Eso ahora solo se cambia en el sitio web del bot, así que Discord no lo ofrece.',
  'A TO can turn it back on with `/t-o feature-select`.': 'Un TO puede volver a encenderlo con `/t-o feature-select`.',
  'Someone with Manage Server can switch the setup commands, on the bot\'s website.': 'Alguien con el permiso Gestionar servidor puede encender o apagar los comandos de configuración en el sitio web del bot.',
  'AI commands aren\'t open to this server yet. Ask in the support server: {0}': 'Los comandos de IA todavía no están abiertos para este servidor. Pregunta en el servidor de soporte: {0}',
  'The bot is stopped by its owner right now.': 'Su dueño tiene el bot detenido ahora mismo.',
  'The bot\'s owner switched it off in this server.': 'El dueño del bot lo apagó en este servidor.',
  'That one is switched off everywhere for now, by the bot\'s owner.': 'El dueño del bot tiene eso apagado en todos lados por ahora.',
  '-# Every set, stream alert, match call, next opponent, top 8 and reg reminder that\'s switched on here posts from it.': '-# De este torneo se publica cada set, aviso de stream, llamado de partida, próximo rival, top 8 y recordatorio de inscripción que esté activado aquí.',
  '{0} is already tracked.': '{0} ya está seguido.',
  'Saved list': 'Lista guardada',
  'Nobody on it yet. `/t-o saved-list add` puts a tracked player on it.': 'Todavía no hay nadie. `/t-o saved-list add` agrega a un jugador seguido.',
  'Nobody on it yet. A TO puts tracked players on it on the bot\'s website.': 'Todavía no hay nadie. Un TO agrega jugadores seguidos en el sitio web del bot.',
  'No posts are narrowed to it yet. Choose which ones with `/t-o saved-list settings`.':
    'Todavía no hay publicaciones limitadas a la lista. Elige cuáles con `/t-o saved-list settings`.',
  'No posts are narrowed to it yet. A TO picks which ones on the bot\'s website.':
    'Todavía no hay publicaciones limitadas a la lista. Un TO elige cuáles en el sitio web del bot.',
  '**Only covers the list:** {0}': '**Solo cubre la lista:** {0}',
  '-# Use `/t-o standings` for separate results.': '-# Usa `/t-o standings` para publicar resultados por separado.',
  '-# Nobody is on it, so those posts won\'t go out until someone is.': '-# No hay nadie en la lista, así que esas publicaciones no saldrán hasta que haya alguien.',
  'change the saved list': 'cambiar la lista guardada',
  '{0} is already on the list.': '{0} ya está en la lista.',
  'Put {0} on the list.': 'Agregué a {0} a la lista.',
  '{0} isn\'t on the list.': '{0} no está en la lista.',
  'Took {0} off the list.': 'Saqué a {0} de la lista.',
  'Saved.': 'Guardado.',

  // local.js

  // personal.js
  'Going through your sets': 'Revisando tus sets',
  'Comparing {0} and {1}': 'Comparando {0} y {1}',
  '`/t-o auto-posts` changes what every tournament posts.': '`/t-o auto-posts` cambia lo que publican todos los torneos.',
  'Everything is still off. Someone with Manage Server can turn on what this server wants here: {0}': 'Todavía está todo apagado. Alguien con el permiso Gestionar servidor puede encender lo que quiera este servidor aquí: {0}',
  'I follow Smash players and tournaments on start.gg and post their results in your server, with stats, match calls and reminders.': 'Sigo a jugadores y torneos de Smash en start.gg y publico sus resultados en tu servidor, con estadísticas, llamados de partida y recordatorios.',
  'Add me to a server: {0}': 'Agrégame a un servidor: {0}',
  'I work in servers. Run `/help` in one I\'m in to see what I do there.': 'Funciono en servidores. Usa `/help` en uno donde esté para ver qué hago ahí.',
  'You manage this server, so you can do it here: {0}': 'Administras este servidor, así que puedes hacerlo aquí: {0}',
  'You manage this server, so give yourself the TO role first.': 'Administras este servidor, así que primero date el rol de TO.',
  '-# To let TOs see `/t-o` in Discord, allow their role on it in Server Settings > Integrations.': '-# Para que los TO vean `/t-o` en Discord, permite su rol en Ajustes del servidor > Integraciones.',
  '-# Changing settings needs Manage Server until **TO setup** is switched on, on the website.': '-# Cambiar los ajustes requiere el permiso Gestionar servidor hasta que se encienda **Configuración de TO** en el sitio web.',
  'Reg reminders post {0} before registration ends, starting <t:{1}:R>. Nobody can ask for a ping until pings are switched on.': 'Los recordatorios de inscripción se publican {0} antes de que cierre la inscripción, empezando <t:{1}:R>. Nadie puede pedir una mención hasta que se enciendan las menciones.',
  'A lot of people are asking right now. Try again in a minute.': 'Hay mucha gente preguntando ahora mismo. Inténtalo de nuevo en un minuto.',
};
