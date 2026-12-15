// /help, in src/embeds/system.js. the full list is the reference, so every line keeps all its detail
export default {
  'Sama-tracker': 'Sama-tracker',
  // the short card
  '**Start here**': '**Empieza aquí**',
  '`/player-track add` post your placements here · `/player-track posts` your set results and stream alerts too':
    '`/player-track add` publica aquí tus posiciones · `/player-track posts` también tus resultados de sets y avisos de stream',
  '`/notification-settings` choose your pings and DMs': '`/notification-settings` elige tus avisos y mensajes directos',
  '`/help verbose:True` the full list with the details': '`/help verbose:True` la lista completa con los detalles',
  '**Look up stats**': '**Consulta estadísticas**',
  '`/stats` record and placements · `/recent` latest sets · `/run` current run and next opponent':
    '`/stats` récord y posiciones · `/recent` últimos sets · `/run` recorrido actual y próximo rival',
  '`/h2h opponent:` record and one-line odds · `/predict opponent:` odds and why':
    '`/h2h opponent:` historial y probabilidades en una línea · `/predict opponent:` probabilidades y por qué',
  '`/scout opponent:` form and habits · `/progress` last 30 days vs the 30 before':
    '`/scout opponent:` forma y hábitos · `/progress` últimos 30 días contra los 30 anteriores',
  '`/characters` reported characters · `/doubles` 2v2 record':
    '`/characters` personajes reportados · `/doubles` récord en 2v2',
  '**TOs**': '**TOs**',
  '`/t-o tournament add tournament:` post every set, stream, call and top 8 from it · `/t-o tournament posts` change what one posts':
    '`/t-o tournament add tournament:` publica cada set, stream, llamado y top 8 de un torneo · `/t-o tournament posts` cambia lo que publica uno',
  '`/t-o role add user:` hand out the TO role · `/t-o role set role:` use an existing role':
    '`/t-o role add user:` da el rol TO · `/t-o role set role:` usa un rol que ya existe',
  '-# TOs can use `/t-o auto-posts`, track, untrack, change posts and set pings for anyone. Until the server has a TO role, Manage Server counts as one':
    '-# Los TOs pueden usar `/t-o auto-posts`, seguir y dejar de seguir, y cambiar publicaciones y pings de cualquiera. Mientras el servidor no tenga rol TO, Gestionar servidor cuenta como uno',
  '**Tournaments**': '**Torneos**',
  '`/who-registered tournament:` who\'s here · `/registration-warn tournament: user:` nudge the unregistered':
    '`/who-registered tournament:` quién de aquí va · `/registration-warn tournament: user:` avisa a quien no se ha inscrito',
  '`/tracked-upcoming` upcoming tournaments tracked players entered · `/bracket-path` bracket links · `/stream_link` stream links':
    '`/tracked-upcoming` próximos torneos con jugadores seguidos · `/bracket-path` enlaces de brackets · `/stream_link` enlaces de streams',
  '**More**': '**Más**',
  '`/slippi leaderboard` netplay ranks': '`/slippi leaderboard` rangos de netplay',
  '`/matchmaking role game:` get game pings': '`/matchmaking role game:` recibe pings para jugar',
  '`/matchmaking search game:` find games': '`/matchmaking search game:` busca partidas',
  '`/data` the MNSB and UB Smash data pages': '`/data` las páginas de datos de MNSB y UB Smash',
  '`/t-o auto-posts` what posts here': '`/t-o auto-posts` qué se publica aquí',
  '`/sama-status` uptime and last checks': '`/sama-status` tiempo encendido y últimas revisiones',
  '`/socials` saved links': '`/socials` enlaces guardados',
  '`/profile` start.gg profiles': '`/profile` perfiles de start.gg',
  '`/view_pfp` my picture': '`/view_pfp` mi foto',
  '`/samai` ask sam.ai': '`/samai` pregúntale a sam.ai',
  '`/64` `/melee` `/brawl` `/sm4sh` `/ult` `/pplus`': '`/64` `/melee` `/brawl` `/sm4sh` `/ult` `/pplus`',
  '`/go-sabres` for fun': '`/go-sabres` para divertirse',
  '`/go-sabres` Sabres photos and official GIFs. Never sends the same image twice in a row':
    '`/go-sabres` fotos de los Sabres y GIFs oficiales. Nunca manda la misma imagen dos veces seguidas',
  '-# `/t-o auto-posts sabres:True` posts Sabres final scores here after each game, green for a win and red for a loss':
    '-# `/t-o auto-posts sabres:True` publica aquí el marcador final de los Sabres después de cada partido, en verde si ganan y en rojo si pierden',
  '**Sabres finals.** Score, goals by period, shots and hits. Checked every 5 minutes on game day. Off unless `/t-o auto-posts sabres` turns it on':
    '**Finales de los Sabres.** Marcador, goles por período, tiros y golpes. Se revisan cada 5 minutos los días de partido. Se activan con `/t-o auto-posts sabres`',
  '`/go-bills` for fun': '`/go-bills` para divertirse',
  // the full list
  '**General**': '**General**',
  '`/help` this list': '`/help` esta lista',
  '`/sama-status` uptime, when the latest version was deployed, the last start.gg and Slippi checks, and whether start.gg is down':
    '`/sama-status` tiempo encendido, cuándo se publicó la última versión, las últimas revisiones de start.gg y Slippi, y si start.gg está caído',
  '`/data` links to the MNSB and UB Smash data pages: every tournament\'s attendance, winners, who came to the most nights and characters':
    '`/data` enlaces a las páginas de datos de MNSB y UB Smash: asistencia de cada torneo, ganadores, quién vino a más noches y personajes',
  '`/socials` saved streams and social links': '`/socials` streams y redes guardados',
  '`/t-o socials` add or remove those links. TOs only':
    '`/t-o socials` agrega o quita esos enlaces. Solo TOs',
  '**TO settings**': '**Ajustes de TO**',
  '-# Leave every option blank to see the current settings. Only TOs can change them':
    '-# Deja todas las opciones vacías para ver los ajustes actuales. Solo los TOs pueden cambiarlos',
  '**Tracking players**': '**Seguir jugadores**',
  '`/player-track add` track yourself with your start.gg profile link, or leave it out to be found by the Discord on your start.gg. TOs can add anyone by picking them with `user:` or by start.gg link or ID. Their placements, set results and stream alerts post here, at any tournament':
    '`/player-track add` síguete con tu enlace de perfil de start.gg, o déjalo vacío para que te encuentre por el Discord de tu start.gg. Los TOs pueden agregar a cualquiera eligiéndolo con `user:` o con el enlace o ID de start.gg. Sus posiciones, resultados de sets y avisos de stream se publican aquí, en cualquier torneo',
  '`/player-track remove` stop tracking yourself, or anyone if you\'re a TO. Asks first, then Undo puts them back with their settings for a minute':
    '`/player-track remove` deja de seguirte, o a cualquiera si eres TO. Pregunta primero, y luego Deshacer lo devuelve con sus ajustes durante un minuto',
  '`/player-track list` everyone tracked, and the tracked tournaments': '`/player-track list` todos los jugadores seguidos y los torneos seguidos',
  '`/player-track posts` your set results and stream alerts on or off. TOs can change anyone\'s, or everyone\'s with `player:all`, which asks first. Anyone can look':
    '`/player-track posts` enciende o apaga tus resultados de sets y avisos de stream. Los TOs pueden cambiar los de cualquiera, o los de todos con `player:all`, que pregunta primero. Cualquiera puede verlos',
  '`/t-o cleanup` untrack everyone whose start.gg Discord isn\'t in this server. Asks first. TOs only':
    '`/t-o cleanup` deja de seguir a todos los que no tengan su Discord de start.gg en este servidor. Pregunta primero. Solo TOs',
  '`/tracked-upcoming` tracked tournaments, and any other with 3 or more tracked players. `player:` checks one person, live from start.gg when linked but not tracked, `user:` a server member, and `game:` limits to Ultimate or Melee (both when left out)':
    '`/tracked-upcoming` torneos seguidos, y cualquier otro con 3 o más jugadores seguidos. `player:` revisa a una persona, en vivo desde start.gg si está vinculada pero no la sigo, `user:` a un miembro del servidor, y `game:` lo limita a Ultimate o Melee (ambos si lo dejas vacío)',
  '`/recent` latest sets': '`/recent` últimos sets',
  '`/run` your run and next opponent in each bracket, soonest first, with the station and scheduled time when the TO sets them. Only you see it, and its head-to-head buttons too':
    '`/run` tu recorrido y próximo rival en cada bracket, el más próximo primero, con la estación y la hora programada cuando el TO las pone. Solo tú lo ves, y sus botones de cara a cara también',
  '-# New players start with set results and stream alerts off. `player:all` works with posts, upcoming and recent. Leaving `player` out means you':
    '-# Los jugadores nuevos empiezan con los resultados de sets y avisos de stream apagados. `player:all` funciona con posts, upcoming y recent. Dejar `player` vacío significa tú',
  '-# Players with no reported sets in 6 months come off the track list on their own':
    '-# Quien pase 6 meses sin sets reportados sale solo de la lista de seguidos',
  '`/t-o role add` give someone the TO role. TOs only': '`/t-o role add` dale a alguien el rol TO. Solo TOs',
  '`/t-o role set` use an existing server role for TO privileges. Needs Manage Server':
    '`/t-o role set` usa un rol que ya exista en el servidor para los permisos de TO. Necesita Gestionar servidor',
  '`/t-o role remove` take the TO role off someone. Refuses to remove the last known TO. TOs only':
    '`/t-o role remove` quítale a alguien el rol TO. No quita al último TO conocido. Solo TOs',
  '`/t-o role list` who the TOs are': '`/t-o role list` quiénes son los TOs',
  '-# TOs can control automatic messages, track, untrack, change posts and set pings for anyone, and take anyone off the Slippi watchlist. Everyone else only changes their own. Until the server has a TO role, Manage Server counts as one':
    '-# Los TOs manejan las publicaciones automáticas, siguen y dejan de seguir, cambian publicaciones y pings de cualquiera y quitan a cualquiera de la lista de Slippi. Los demás solo cambian lo suyo. Mientras el servidor no tenga rol TO, Gestionar servidor cuenta como uno',
  '`/notification-settings` shows your settings. Available here: {0}': '`/notification-settings` muestra tus ajustes. Opciones disponibles: {0}',
  '`all` changes every available notification.': '`all` cambia todos los avisos disponibles.',
  'TOs can use `user:` to change another member’s pings.': 'Los TOs pueden cambiar los avisos de otra persona con `user:`.',
  'TOs can also use `player:` for a tracked player. `player:all` asks first.': 'Los TOs también pueden elegir a un jugador seguido con `player:`. `player:all` pide confirmación.',
  'For pings about your sets, connect Discord on start.gg.': 'Para los avisos de tus sets, conecta Discord en start.gg.',
  '-# Stat replies here are private.': '-# Aquí las respuestas de estadísticas son privadas.',
  '-# Stat replies here are public. `/scout` and `/run` stay private.': '-# Aquí las respuestas de estadísticas son públicas. `/scout` y `/run` siguen en privado.',
  '**Matchmaking**': '**Matchmaking**',
  '`/matchmaking role` get the Ultimate or Melee Matchmaking role with `game:`, or take it off if you have it. `duration:` keeps it for that many hours, like 2 or 0.5 for 30 minutes, then it comes off on its own':
    '`/matchmaking role` toma el rol Ultimate o Melee Matchmaking con `game:`, o quítatelo si ya lo tienes. `duration:` te lo deja esas horas, como 2, o 0.5 para 30 minutos, y luego se quita solo',
  '`/matchmaking search` ping that role to find games. `message:` says what you want, like your connect code. `thread:True` starts a thread to arrange them, named like `Melee:Sam (10/21)`. Only people with the role can, once every 10 minutes per game':
    '`/matchmaking search` dale ping a ese rol para buscar partidas. `message:` dice lo que buscas, como tu código de conexión. `thread:True` abre un hilo para organizarlas, con un nombre como `Melee:Sam (10/21)`. Solo quienes tienen el rol pueden usarlo, una vez cada 10 minutos por juego',
  '`/matchmaking channel` where a game\'s searches post with `game:` and `channel:`, or every game\'s with `game:All games`. TOs only to change it, anyone can look. Left out means wherever the command runs. `clear:True` goes back to that':
    '`/matchmaking channel` dónde se publican las búsquedas de un juego, con `game:` y `channel:`, o las de todos con `game:Todos los juegos`. Solo los TOs lo cambian, cualquiera puede verlo. Vacío significa donde se use el comando. `clear:True` vuelve a eso',
  '`/t-o role set-matchmaking game: role:` point Ultimate or Melee pings at a role that already exists, like a wifi role. Needs Manage Server': '`/t-o role set-matchmaking game: role:` dirige los pings de Ultimate o Melee a un rol que ya existe, como un rol wifi. Necesita Gestionar servidor',
  '-# Anyone can @ the roles without the commands too. The bot makes each matchmaking role the first time someone asks for it, unless a TO already pointed it at an existing role':
    '-# Cualquiera puede mencionar los roles con @ sin usar los comandos. El bot crea cada rol de matchmaking la primera vez que alguien lo pide, salvo que un TO ya lo haya dirigido a un rol existente',
  '**Smash helper**': '**Ayudante de Smash**',
  '`/ask-me` ask about Buffalo stats, matchups, or how to use the bot. Plain text answer, like "how often did Tea attend" or "how do I beat Snake"': '`/ask-me` pregunta sobre estadísticas de Buffalo, matchups o cómo usar el bot. Respuesta en texto, como "cuántas veces fue Tea" o "cómo le gano a Snake"',
  '-# Mention me for the same helper. Three questions run at once. The bot owner can see the last 50 questions and replies for this server. `/t-o feature-select group:ask` controls both': '-# Mencióname para usar el mismo ayudante. Respondo hasta tres preguntas a la vez. El dueño del bot puede ver las últimas 50 preguntas y respuestas de este servidor. `/t-o feature-select group:ask` controla ambas formas',
  '**Player stats**': '**Estadísticas de jugadores**',
  '`/stats` set record, placements and best upset': '`/stats` récord de sets, posiciones y mejor upset',
  '`/doubles` one player\'s 2v2 record, partners and placements': '`/doubles` récord en 2v2 de un jugador, sus compañeros y posiciones',
  '`/h2h` record against someone, with one-line odds': '`/h2h` historial contra alguien, con las probabilidades en una línea',
  '`/predict` odds of beating someone in Ultimate, or Melee with `melee:True`, and why. `verbose:True` is the full breakdown, with how much each part counts and bars':
    '`/predict` probabilidades de ganarle a alguien en Ultimate, o en Melee con `melee:True`, y por qué. `verbose:True` es el desglose completo, con cuánto cuenta cada parte y barras',
  '`/scout` an opponent\'s form, how often they win game 3 and game 5 in Ultimate, toughest opponents and worst matchups. Needs you tracked or linked, with Discord connected on start.gg':
    '`/scout` la forma de un rival, cuánto gana la partida 3 y la partida 5 en Ultimate, sus rivales más difíciles y peores matchups. Necesita que estés seguido o vinculado, con Discord conectado en start.gg',
  '`/progress` last 30 days vs the 30 before, by game': '`/progress` últimos 30 días contra los 30 anteriores, por juego',
  '`/characters` reported characters. `game:` Ultimate or Melee, left out it\'s whichever has more':
    '`/characters` personajes reportados. `game:` Ultimate o Melee; si lo dejas vacío, el que tenga más',
  '-# `verbose:True` shows more, same as the Full report button on short reports other than `/progress` and `/predict`. `melee:True` sticks to Melee and adds Slippi ranks for players on the watchlist, which all-Melee reports show anyway. Melee cards say Melee at the top, other games show nothing there since Ultimate is the default. Melee `/predict`, `/h2h` and `/scout` odds count them when both players are ranked, even with no Melee sets to go on. `/characters game:Melee` adds Slippi ranked picks. Slippi ranked is singles, so `/doubles` leaves it out':
    '-# `verbose:True` muestra más, igual que el botón Informe completo de los informes cortos, menos `/progress` y `/predict`. `melee:True` se queda en Melee y suma los rangos de Slippi de quienes están en la lista, que los informes de solo Melee muestran de todos modos. Las tarjetas de Melee dicen Melee arriba; los otros juegos no muestran nada ahí, porque Ultimate es el predeterminado. Las probabilidades de Melee en `/predict`, `/h2h` y `/scout` cuentan los rangos cuando los dos jugadores tienen uno, aunque no haya sets de Melee. `/characters game:Melee` suma los personajes de Slippi ranked. Slippi ranked es de singles, así que `/doubles` lo deja fuera',
  '-# `since:2026-01-01` counts only sets since that date, and `venue:` only offline or online tournaments, on `/stats`, `/h2h`, `/scout` and `/predict`. Full report buttons keep them':
    '-# `since:2026-01-01` cuenta solo los sets desde esa fecha, y `venue:` solo torneos presenciales o en línea, en `/stats`, `/h2h`, `/scout` y `/predict`. Los botones de Informe completo los mantienen',
  '-# Any player or opponent box also takes a start.gg profile link or ID, for someone nobody tracked or linked. It looks them up without tracking them':
    '-# Cualquier casilla de jugador u oponente también acepta un enlace o ID de perfil de start.gg, para alguien que nadie sigue ni vinculó. Lo busca sin seguirlo',
  '-# Your commands take start.gg turns one at a time. One sent while another loads says Queued and starts after it, up to 3 waiting. When start.gg is backed up for everyone, new commands ask you to try again in a minute. A public report done over a minute after you asked comes in a new message that pings you':
    '-# Tus comandos usan start.gg de uno en uno. Uno que mandes mientras otro carga dice En cola y empieza después, con hasta 3 esperando. Cuando start.gg está saturado para todos, los comandos nuevos te piden intentar en un minuto. Un informe público que termina más de un minuto después llega en un mensaje nuevo con ping para ti',
  '-# No typing: long-press someone, then Apps, then **H2H with me** or **Scout them**. `/run`, match calls, next opponents and stream alerts have head-to-head buttons for the set coming up, which run the short report and come off when it ends':
    '-# Sin escribir: mantén presionado a alguien, luego Aplicaciones, y luego **H2H conmigo** o **Estudiar rival**. `/run`, los llamados de partida, los próximos rivales y los avisos de stream tienen botones de cara a cara para el set que viene, que muestran el informe corto y se quitan cuando termina',
  '-# Player lists start with whoever you picked last, and a name matches with any spacing, case or punctuation. A name that matches nobody gets the closest one suggested':
    '-# Las listas de jugadores empiezan con quien elegiste la última vez, y un nombre coincide sin importar espacios, mayúsculas o signos. Si un nombre no coincide con nadie, se sugiere el más parecido',
  '-# An event named for Melee but tagged on start.gg as Ultimate counts as Melee, and the other way around':
    '-# Un evento con nombre de Melee pero marcado en start.gg como Ultimate cuenta como Melee, y al revés',
  '**Slippi ranked**': '**Slippi ranked**',
  '`/slippi add` add your connect code to the watchlist, or leave it out to find yours on your start.gg. TOs can add anyone\'s, and `user:` says whose it is':
    '`/slippi add` agrega tu código de conexión a la lista de Slippi, o déjalo vacío para encontrar el tuyo en tu start.gg. Los TOs pueden agregar el de cualquiera, y `user:` dice de quién es',
  '`/slippi remove` take yourself off the watchlist, or anyone if you\'re a TO, with an Undo button for a minute':
    '`/slippi remove` quítate de la lista de Slippi, o a cualquiera si eres TO, con un botón para deshacer durante un minuto',
  '`/slippi rank` rank, rating, record, characters and past seasons. Takes any connect code, and left out finds the code you added in any server':
    '`/slippi rank` rango, rating, récord, personajes y temporadas pasadas. Acepta cualquier código de conexión, y vacío encuentra el código que agregaste en cualquier servidor',
  '`/slippi leaderboard` best rank first. `hide_inactive:True` hides players with no ranked sets this season': '`/slippi leaderboard` primero el mejor rango. `hide_inactive:True` oculta a quienes no jugaron sets ranked esta temporada',
  '-# Cards show the rank badge and their most played character. Tracked players get added on their own once their code turns up in a start.gg netplay registration. Ranks come from slippi.gg, which has no public API, so this can break if Slippi changes it':
    '-# Las tarjetas muestran la insignia de rango y el personaje más jugado. Los jugadores seguidos se agregan solos en cuanto su código aparece en una inscripción de netplay en start.gg. Los rangos salen de slippi.gg, que no tiene API pública, así que esto puede fallar si Slippi la cambia',
  '`/t-o tournament add` track a tournament. What it posts follows `/t-o auto-posts`, and `registration:` sets reg reminders and 1-hour DMs for it alone. `schedule:` sets custom reminder times, `add_event:on` also makes a Discord event':
    '`/t-o tournament add` sigue un torneo. Lo que publica sigue a `/t-o auto-posts`, y `registration:` fija solo para él los recordatorios de inscripción y los DMs 1 hora antes. `schedule:` pone horarios de recordatorio propios, `add_event:on` también crea un evento de Discord',
  '`/t-o tournament remove` stop tracking one. Asks first, then Undo puts it back for a minute':
    '`/t-o tournament remove` deja de seguir uno. Pregunta primero, y luego Deshacer lo devuelve durante un minuto',
  '`/t-o tournament posts` one tracked tournament\'s sets, streams, calls, next opponents, top 8s and registration on or off. `default` follows `/t-o auto-posts` again. `schedule:` changes the reminder times, `schedule:default` goes back to the usual four':
    '`/t-o tournament posts` enciende o apaga los sets, streams, llamados, próximos rivales, top 8 e inscripción de un torneo seguido. `default` vuelve a seguir a `/t-o auto-posts`. `schedule:` cambia los horarios de recordatorio, `schedule:default` vuelve a los cuatro de siempre',
  '`/who-registered` who here is registered, by name so nobody gets pinged. `by_event:True` groups it by event':
    '`/who-registered` quién de aquí está inscrito, por nombre para que nadie reciba ping. `by_event:True` lo agrupa por evento',
  '`/registration-warn` warn someone who isn\'t registered yet. If they are, it just says so. Once per person per tournament in 12 hours, and 10 a day from anyone but a TO':
    '`/registration-warn` avísale a alguien que todavía no se ha inscrito. Si ya lo está, solo lo dice. Una vez por persona y torneo cada 12 horas, y 10 al día para quien no es TO',
  '`/bracket-path` bracket links for tracked tournaments, 30 min before the start to 6 hours after the end':
    '`/bracket-path` enlaces de brackets de torneos seguidos, desde 30 min antes del inicio hasta 6 horas después del final',
  '`/stream_link` stream links for tournaments that are tracked or have tracked players, live or starting within 30 min':
    '`/stream_link` enlaces de stream de torneos seguidos o con jugadores seguidos, en vivo o que empiezan en menos de 30 min',
  '`/t-o tournament event` make a Discord event from a start.gg link, without tracking it. Its streams go in the description':
    '`/t-o tournament event` crea un evento de Discord desde un enlace de start.gg, sin seguirlo. Sus streams van en la descripción',
  '`/t-o tournament list` every tracked tournament, when and where, its next reminder, and its Discord event and threads, then the ones tracked players entered that aren\'t tracked. Anyone can look':
    '`/t-o tournament list` cada torneo seguido, cuándo y dónde, su próximo recordatorio, y su evento de Discord e hilos, y después los que tienen jugadores seguidos pero no están seguidos. Cualquiera puede verlo',
  '-# `/t-o tournament` is TOs only, other than `list`. `tournament:` takes a link or one the bot knows. Discord events follow start.gg\'s time, end time, cover photo, place and streams, checked every 15 minutes, and get cancelled if the tournament is deleted there. Cards and DMs show the venue\'s address when the TO put it on start.gg, linked to a map':
    '-# `/t-o tournament` es solo para TOs, salvo `list`. `tournament:` acepta un enlace o uno que el bot ya conoce. Los eventos de Discord siguen la hora, hora de fin, foto de portada, lugar y streams de start.gg, revisados cada 15 minutos, y se cancelan si el torneo se borra ahí. Las tarjetas y los DMs muestran la dirección del lugar cuando el TO la puso en start.gg, con enlace a un mapa',
  '**Fun**': '**Diversión**',
  '`/64` a 64 old head who says 64 did it first': '`/64` un veterano de 64 que dice que 64 lo hizo primero',
  '`/melee` a Melee purist with a take': '`/melee` un purista de Melee con una opinión',
  '`/brawl` the last person still defending Brawl': '`/brawl` la última persona que todavía defiende Brawl',
  '`/sm4sh` a love letter to Smash 4': '`/sm4sh` una carta de amor a Smash 4',
  '`/ult` an Ultimate player who hates Ultimate': '`/ult` un jugador de Ultimate que odia Ultimate',
  '`/pplus` a Project+ player who wants you on netplay': '`/pplus` un jugador de Project+ que te quiere en netplay',
  '`/go-bills` Live pro-Bills photos and official Bills GIFs. Never sends the same image twice in a row':
    '`/go-bills` fotos a favor de los Bills en vivo y GIFs oficiales de los Bills. Nunca manda la misma imagen dos veces seguidas',
  '`/samai` ask sam.ai, Samatron\'s AI, one question, with an optional picture. It doesn\'t remember past ones, so each starts fresh. Answers in Spanish on a Spanish server. `link:True` just gives the site link and ignores any prompt or image':
    '`/samai` hazle una pregunta a sam.ai, la IA de Samatron, con una foto si quieres. No recuerda las anteriores, así que cada una empieza de cero. Responde en español en un servidor en español. `link:True` solo da el enlace a la página e ignora cualquier pregunta o foto',
  '`/view_pfp` my profile picture, full size': '`/view_pfp` mi foto de perfil, en tamaño completo',
  '-# `/t-o auto-posts bills:True` posts Bills final scores here after each game, green for a win and red for a loss':
    '-# `/t-o auto-posts bills:True` publica aquí el marcador final de los Bills después de cada partido, en verde si ganan y en rojo si pierden',
  '**Posted here automatically**': '**Se publica aquí automáticamente**',
  '**Posted here for tournaments**': '**Se publica aquí para los torneos**',
  '**Set results.** Every finished set at a tracked tournament, and anywhere else the sets of tracked players, plus a tracked player\'s first DQ in an event. For an hour after, a winner or score the TO fixes gets edited in, and a reset set gets marked. `/t-o auto-posts set_colors` colors them green for a win, red for a loss, gold when two tracked players meet and blue when nobody tracked played':
    '**Resultados de sets.** Cada set terminado en un torneo seguido, y en cualquier otro los sets de los jugadores seguidos, más el primer DQ de un jugador seguido en un evento. Durante una hora, si el TO corrige el ganador o el marcador se edita, y un set reiniciado se marca. `/t-o auto-posts set_colors` los colorea verde si gana, rojo si pierde, dorado entre dos jugadores seguidos y azul cuando no jugó nadie seguido',
  '**Stream alerts.** Sets on stream or up next in the stream queue for 30 seconds, at tracked tournaments and for tracked players anywhere, pinging whoever is playing and turned on stream pings':
    '**Avisos de stream.** Sets en stream o siguientes en la cola del stream durante 30 segundos, en torneos seguidos y para jugadores seguidos en cualquier torneo, con ping a quien juegue y haya activado los pings de stream',
  '**Match calls.** Called sets with someone who turned on call pings, pinging them with You\'re up and the station when start.gg has one, all four in one message for doubles. At a tracked tournament every called set posts, pinged or not. A call the TO takes back gets crossed out, and calling it again pings again. At a netplay event it shows each side\'s Slippi connect code from their registration':
    '**Llamados de partida.** Sets llamados con alguien que haya activado los pings de llamados, con ping y Te toca y la estación cuando start.gg la tiene, los cuatro en un mensaje en dobles. En un torneo seguido se publica cada set llamado, con ping o sin él. Si el TO quita un llamado se tacha, y si lo vuelve a llamar hay ping otra vez. En un evento de netplay muestra el código de conexión de Slippi de cada lado, de su inscripción',
  '**Next opponents.** A set that hasn\'t started with both players known, once it\'s the soonest either of them has left in the event: called, queued, ready, then waiting, then by round. Every one at a tracked tournament except round 1, and anywhere else the ones with someone who turned on next opponent pings, pinging them, round 1 included. Shows the station and scheduled time when the TO sets them. If the TO puts someone else in the set within the hour, the card gets crossed out':
    '**Próximos rivales.** Un set que no ha empezado y ya tiene a los dos jugadores, cuando es el más próximo que le queda a alguno de ellos en el evento: llamado, en cola, listo y luego en espera, y después por ronda. Todos en un torneo seguido salvo la ronda 1, y en otros los que tengan a alguien que haya activado los pings de próximo rival, con ping, ronda 1 incluida. Muestra la estación y la hora programada cuando el TO las pone. Si el TO pone a otra persona en el set dentro de la hora, la tarjeta se tacha',
  '**Tournament starting.** An hour before a tournament with 3+ people to list, with the streams from its start.gg page. At a tracked tournament, `/t-o auto-posts starting_list` picks everyone entered, server members who entered or tracked players only. Past `starting_max` people, 32 by default, it\'s skipped':
    '**Torneo por empezar.** Una hora antes de un torneo con 3 o más personas para mostrar, con los streams de su página de start.gg. En un torneo seguido, `/t-o auto-posts starting_list` elige a todos los inscritos, a los miembros del servidor inscritos o solo a los jugadores seguidos. Con más de `starting_max` personas, 32 por defecto, no se publica',
  '**Tracked player placements.** How tracked players finished, with the top 8 when every event finishes at a tracked tournament, even if top 8 posts are off. Otherwise 12 hours after it ends. Projected placements get edited once start.gg has them final':
    '**Posiciones de los jugadores seguidos.** Cómo quedaron los jugadores seguidos, con el top 8 cuando termina cada evento de un torneo seguido, aunque las publicaciones de top 8 estén apagadas. Si no, 12 horas después de que termina. Las posiciones proyectadas se editan cuando start.gg las tiene finales',
  '**Top 8s.** The full top 8 of each event at a tracked tournament, as soon as the bracket is finished':
    '**Top 8.** El top 8 completo de cada evento de un torneo seguido, en cuanto termina el bracket',
  '**Registration reminders.** Tracked tournaments 7 days, 3 days and a day out, then a last call 6 hours before, pinging the Reg Reminders role':
    '**Recordatorios de inscripción.** Torneos seguidos 7 días, 3 días y un día antes, y una última llamada 6 horas antes, con ping al rol Reg Reminders',
  '-# `dm_registration` DMs you 1 hour before registration closes, skipped once you\'re registered, and `dm_start` DMs you 1 hour before the start, both only while you\'re in this server. When registration closes within an hour of the start there\'s one DM, the start one':
    '-# `dm_registration` te manda un DM 1 hora antes de que cierre la inscripción, salvo que ya estés inscrito, y `dm_start` te manda un DM 1 hora antes del inicio, los dos solo mientras sigas en este servidor. Cuando la inscripción cierra a menos de una hora del inicio, llega un solo DM, el del inicio',
  '**Discord events.** Each upcoming tracked tournament gets a Discord event with start.gg\'s cover photo and streams in the description, once. Off unless `/t-o auto-posts events` turns it on':
    '**Eventos de Discord.** Cada próximo torneo seguido recibe un evento de Discord con la foto de portada de start.gg y los streams en la descripción, una vez. Apagado salvo que `/t-o auto-posts events` lo encienda',
  '**Slippi ranks.** Watchlist changes, checked every 10 minutes. Tracked players can be discovered from connect codes entered on start.gg. When a season ends, a wrap-up with the final ranks, biggest climbers and most played characters':
    '**Rangos de Slippi.** Cambios en la lista de Slippi, revisados cada 10 minutos. Los jugadores seguidos se pueden descubrir por los códigos de conexión puestos en start.gg. Cuando termina una temporada, un cierre con los rangos finales, los que más subieron y los personajes más jugados',
  '**Bills finals.** The final score with the other team\'s logo, green for a win and red for a loss, checked daily and every 5 minutes on game day. Off unless `/t-o auto-posts bills` turns it on':
    '**Finales de los Bills.** El marcador final con el logo del otro equipo, en verde si ganan y en rojo si pierden, revisado cada día y cada 5 minutos el día del partido. Apagado salvo que `/t-o auto-posts bills` lo encienda',
  '**Weekly recap.** Tracked players with a non-DQ singles set that week. Sunday 9 pm ET unless `/t-o schedule` changes it':
    '**Resumen semanal.** Los jugadores seguidos con un set de singles sin DQ esa semana. Domingo 9 pm ET salvo que `/t-o schedule` lo cambie',
  '**Upcoming this week.** The tournaments tracked players registered for, until the next one. Turned on with `upcoming` in `/t-o auto-posts`, scheduled with `/t-o schedule`, Sunday 9 pm ET by default':
    '**Próximos esta semana.** Los torneos en los que se inscribieron los jugadores seguidos, hasta el siguiente. Se activa con `upcoming` en `/t-o auto-posts` y su horario va en `/t-o schedule`, domingo 9 pm ET por defecto',
  '**Back online.** After the bot was off 10 minutes or more, for how long and that commands sent then need sending again. While start.gg is down, commands say so right away and the bot\'s status shows it':
    '**De vuelta en línea.** Cuando el bot estuvo apagado 10 minutos o más, por cuánto tiempo y que los comandos de ese rato hay que mandarlos otra vez. Mientras start.gg está caído, los comandos lo avisan enseguida y el estado del bot lo muestra',
  '-# Set results, stream alerts, match calls, next opponents, top 8s and registration reminders follow `/t-o auto-posts` at every tournament, and `/t-o tournament posts` turns them on or off for one. Off means none of those cards from it and no pings. Live ones still going on post when turned back on':
    '-# Los resultados de sets, avisos de stream, llamados de partida, próximos rivales, top 8 y recordatorios de inscripción siguen `/t-o auto-posts` en todos los torneos, y `/t-o tournament posts` los enciende o apaga para uno. Apagado significa ninguna de esas tarjetas de ese torneo y ningún ping. Los que siguen en curso se publican al volver a encenderlos',
  '-# Tracked tournaments post their set results, stream alerts, match calls and next opponents in a thread. `/t-o auto-posts threads` picks off, one thread per tournament or one per event for everything, and one per event applies to tracked tournaments too. Each thread pins its channel card until the tournament ends. If a thread can\'t be used, they post here':
    '-# Los torneos seguidos publican sus resultados de sets, avisos de stream, llamados de partida y próximos rivales en un hilo. `/t-o auto-posts threads` elige entre apagado, un hilo por torneo o uno por evento para todo, y uno por evento aplica también a los torneos seguidos. Cada hilo fija su tarjeta en el canal hasta que termina el torneo. Si no se puede usar un hilo, se publican aquí',
  '-# Page {0}/{1}': '-# Página {0}/{1}',
  '`/t-o auto-posts channel:#channel` pick where bot replies and automatic posts go': '`/t-o auto-posts channel:#channel` elige dónde van las respuestas y publicaciones del bot',
  '`/profile` someone\'s start.gg profile. Pick a member with `user:` or paste a profile link in `player:`. Connect Discord on start.gg to be recognized': '`/profile` el perfil de start.gg de alguien. Elige un miembro con `user:` o pega el enlace del perfil en `player:`. Conecta Discord en start.gg para que te reconozca',
  '`/t-o auto-posts` automatic posts for every tournament, auto-track, threads, set result colors, Discord event length, language and the one bot channel. Turning off two or more posts at once asks first':
    '`/t-o auto-posts` publicaciones automáticas de todos los torneos, seguimiento automático, hilos, colores de resultados, duración de eventos de Discord, idioma y el único canal del bot. Apagar dos o más publicaciones a la vez pregunta primero',
  '`/t-o standings` tournament and weekly results for the saved list, plus weekly results for all tracked players':
    '`/t-o standings` resultados por torneo y semanales para la lista guardada, y semanales para todos los jugadores seguidos',
  '`/t-o standings` turn on `saved_results` for tournament standings, `weekly_results` for all tracked players or `saved_weekly` for the saved list. Each posts separately and starts off':
    '`/t-o standings` activa `saved_results` para las posiciones por torneo, `weekly_results` para todos los jugadores seguidos o `saved_weekly` para la lista guardada. Cada publicación es independiente y empieza apagada',
  '`/t-o schedule` day, time and timezone for the weekly recap, standings and Upcoming this week':
    '`/t-o schedule` día, hora y zona horaria del resumen semanal, las clasificaciones y Próximos esta semana',
  '**Saved list tournament standings.** One post per tournament with the saved players’ placements in each bracket':
    '**Clasificación de la lista guardada por torneo.** Una publicación por torneo con las posiciones de los jugadores de la lista en cada cuadro',
  '**Weekly standings for tracked players.** All tracked players who competed, including those on the saved list':
    '**Clasificación semanal de jugadores seguidos.** Todos los jugadores seguidos que compitieron, incluidos los de la lista guardada',
  '**Weekly standings for the saved list.** A separate card for saved players who competed':
    '**Clasificación semanal de la lista guardada.** Una tarjeta aparte para los jugadores de la lista que compitieron',
  '-# Weekly standings go out at recap time. Most singles set wins first, then fewest losses. DQs excluded':
    '-# Las clasificaciones semanales se publican a la hora del resumen. Se ordenan por sets ganados en individuales y luego por menos derrotas. Se excluyen los DQ',
  '`/t-o channels` route the tournament feed, bot updates, other automatic posts or stat lookups to separate channels, or put them back in one with `same:`':
    '`/t-o channels` manda el feed de torneos, actualizaciones, otros posts o estadísticas a canales distintos, o devuélvelos al mismo con `same:`',
  '`channel:` picks the main channel for bot replies and automatic posts, with its threads. Settings work privately anywhere; matchmaking can use another channel': '`channel:` elige el canal principal para respuestas y publicaciones automáticas del bot, con sus hilos. Los ajustes funcionan en privado desde cualquier canal; matchmaking puede usar otro',
  '-# `private:True` on `/stats`, `/h2h`, `/predict`, `/progress`, `/doubles`, `/characters`, `/recent` and `/profile` answers only to you unless a TO set `stat_replies` to public. `/scout` and `/run` always answer privately':
    '-# `private:True` en `/stats`, `/h2h`, `/predict`, `/progress`, `/doubles`, `/characters`, `/recent` y `/profile` responde solo para ti salvo que un TO ponga `stat_replies` en público. `/scout` y `/run` siempre responden en privado',
  '-# `user:` picks a Discord member for `/stats`, `/progress`, `/characters`, `/doubles`, `/recent` and `/run` instead of `player:`, and for `/h2h`, `/predict` and `/scout` instead of `opponent:`. They need to be tracked or linked first': '-# `user:` elige un miembro de Discord para `/stats`, `/progress`, `/characters`, `/doubles`, `/recent` y `/run` en vez de `player:`, y para `/h2h`, `/predict` y `/scout` en vez de `opponent:`. Tienen que estar seguidos o vinculados primero',
  '**Bot updates.** Once per new version in every server\'s bot channel, with when it deployed and the commit message. A missed one retries every minute, including after channel setup or a restart. `/t-o auto-posts updates:False` turns them off':
    '**Actualizaciones del bot.** Una vez por versión nueva en el canal del bot de cada servidor, con cuándo se publicó y el mensaje del commit. Si una no sale, se reintenta cada minuto, incluso después de configurar el canal o reiniciar. `/t-o auto-posts updates:False` las apaga',
  '`/t-o feature-select` turn groups of commands on or off, like the fun commands or stat lookups': '`/t-o feature-select` activa o apaga grupos de comandos, como los de diversión o las estadísticas',
  '`/t-o feature-select` which groups of commands are on here and who sees stat answers (`stat_replies:`). Anyone can look, TOs change them': '`/t-o feature-select` qué grupos de comandos están activos aquí y quién ve las estadísticas (`stat_replies:`). Cualquiera ve, los TOs cambian',
  '`/player-track add` with your start.gg profile link posts your placements, sets and streams here · `/player-track remove` stop': '`/player-track add` con tu enlace de perfil de start.gg publica aquí tus posiciones, sets y streams · `/player-track remove` para dejarlo',
  '-# `player:all` works with upcoming and recent. Leaving `player` out means you': '-# `player:all` funciona con upcoming y recent. Dejar `player` vacío significa tú',
  '`/t-o tournament add tournament:` post every set, stream, call and top 8 from it': '`/t-o tournament add tournament:` publica cada set, stream, llamado y top 8 de un torneo',
  '`/t-o auto-posts auto_track:` track tournaments on their own': '`/t-o auto-posts auto_track:` sigue torneos por su cuenta',
  '`/t-o tournament add` track a tournament, so every set in it posts, whoever plays. What else it posts follows `/t-o auto-posts`. `add_event:on` also makes a Discord event': '`/t-o tournament add` sigue un torneo, así que cada set se publica, juegue quien juegue. Lo demás que publica sigue a `/t-o auto-posts`. `add_event:on` también crea un evento de Discord',
  '`/t-o auto-posts auto_track:` tracks tournaments on their own whose name has a word you list, like `MNSB`, and `auto_track_players:` once that many tracked players register, any number up to 20. Never ones with 128+ entrants': '`/t-o auto-posts auto_track:` sigue solo los torneos cuyo nombre tenga una palabra de tu lista, como `MNSB`, y `auto_track_players:` cuando se inscriban esa cantidad de jugadores seguidos, cualquier número hasta 20. Nunca los de 128 o más inscritos',
  '-# Set results, stream alerts, match calls, next opponents, top 8s and registration reminders follow `/t-o auto-posts` at every tournament. Off means none of those cards and no pings. Live ones still going on post when turned back on': '-# Resultados de sets, avisos de stream, llamados, próximos rivales, top 8 y recordatorios de inscripción siguen a `/t-o auto-posts` en todos los torneos. Apagado significa ninguna de esas tarjetas y ningún ping. Los que siguen en vivo se publican al volver a activarlos',
  '`/t-o saved-list` the saved list, tracked players a TO picks for a big server. `/t-o saved-list settings` narrows stream alerts, set results, placements, the weekly recap or set result colors to just them. Anyone can look, TOs change it':
    '`/t-o saved-list` la lista guardada, jugadores seguidos que elige un TO para un servidor grande. `/t-o saved-list settings` limita a ellos los avisos de stream, los resultados de sets, las posiciones, el resumen semanal o los colores de resultados. Cualquiera puede verla, los TOs la cambian',
  '`/t-o saved-list add player:` the saved list · `/t-o saved-list settings` narrow posts to the people on it': '`/t-o saved-list add player:` la lista guardada · `/t-o saved-list settings` limita publicaciones a la gente de la lista',
  '`/ask-me` the Smash helper: Buffalo stats, matchups, or how to use the bot': '`/ask-me` el ayudante de Smash: estadísticas de Buffalo, matchups o cómo usar el bot',
  'Ping me with a question and I answer the same way, as plain text': 'Mencióname con una pregunta y respondo igual, en texto',
  '`/t-o role set-reminders role:` use an existing role for reg reminder pings. Needs Manage Server': '`/t-o role set-reminders role:` usa un rol que ya existe para los pings de recordatorios. Necesita Gestionar servidor',
};
