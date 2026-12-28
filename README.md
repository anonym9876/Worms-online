# Burrow Brawl

A self-contained, Worms-inspired turn-based artillery game for modern browsers. It uses original procedural visuals and game parameters, plain JavaScript modules, Canvas 2D, and no runtime dependencies or backend.

## Play

Open `index.html` from a local web server or publish this repository with GitHub Pages. ES modules and service workers require a secure context; use `http://localhost` for local play rather than opening the file directly.

- **A / D** or **← / →**: move the active brawler
- **↑ / ↓**: adjust aim
- **Space**: fire
- **R**: start a new match
- On touch screens, use the on-screen controls

Each shot ends the active brawler's turn after the projectile lands. The final team with a brawler standing wins. Blasts remove terrain and damage or push nearby brawlers.

## Included in this version

- Two local teams with two brawlers each, health bars, turn indicators, and win detection
- Procedurally varied island terrain, aim and power controls, wind, animated projectiles, and destructible blast craters
- Responsive Canvas interface, keyboard and touch controls, and a resettable match
- Installable web-app manifest and a versioned offline cache for the included static files

## Known limitations

This is the playable game foundation, not the complete feature set from the original development brief. It does not yet include AI, online or pass-and-play multiplayer, the campaign, a map/team editor, a persistent progression system, the requested weapon/world/mission/achievement counts, audio, or automated browser tests. The match currently runs as a local hot-seat game on one screen; online play and a backend are not required.

## GitHub Pages

In the repository settings, open **Pages** and select **GitHub Actions** as the build and deployment source. The workflow at `.github/workflows/deploy.yml` checks the JavaScript and required static files, then publishes the game on pushes to `main` (or when started manually). All runtime references are relative, so publishing below a repository path works.

The service worker caches the game shell after its first successful load. Browsers only allow service workers on HTTPS (or localhost); the game itself can still run when served without service-worker support.

## License

No separate license has been supplied with this project yet. Add a license before redistributing the repository if you need to grant reuse rights.
