
require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const API_BASE = "https://api.api-ninjas.com/v1";
const cache = new Map();

app.disable("x-powered-by");
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

const LEAGUES = {
  epl: { name: "Premier League", country: "Anglia", short: "PL" },
  laliga: { name: "La Liga", country: "Hiszpania", short: "LL" },
  bundesliga: { name: "Bundesliga", country: "Niemcy", short: "BL" },
  seriea: { name: "Serie A", country: "Włochy", short: "SA" },
  ligue1: { name: "Ligue 1", country: "Francja", short: "L1" },
  ucl: { name: "Liga Mistrzów", country: "Europa", short: "UCL" }
};

function ttl(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function cached(key, seconds, loader) {
  const entry = cache.get(key);

  if (entry && entry.expiresAt > Date.now()) {
    return entry.promise || Promise.resolve(entry.value);
  }

  const promise = loader()
    .then(value => {
      cache.set(key, {
        value,
        expiresAt: Date.now() + seconds * 1000
      });
      return value;
    })
    .catch(error => {
      cache.delete(key);
      throw error;
    });

  cache.set(key, {
    promise,
    expiresAt: Date.now() + seconds * 1000
  });

  return promise;
}

async function apiNinjas(endpoint, params = {}) {
  const key = process.env.API_NINJAS_KEY;

  if (!key) {
    const error = new Error("Brak klucza API_NINJAS_KEY. Dodaj go do pliku .env.");
    error.status = 503;
    error.code = "missing_api_key";
    throw error;
  }

  const url = new URL(`${API_BASE}/${endpoint}`);

  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      url.searchParams.set(k, String(v));
    }
  }

  const response = await fetch(url, {
    headers: {
      "X-Api-Key": key,
      Accept: "application/json"
    },
    signal: AbortSignal.timeout(12000)
  });

  const raw = await response.text();
  let body;

  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = { message: raw.slice(0, 500) };
  }

  if (!response.ok) {
    const error = new Error(
      body?.error || body?.message || `API zwróciło HTTP ${response.status}`
    );
    error.status = response.status;
    error.code = response.status === 429 ? "rate_limit" : "provider_error";
    throw error;
  }

  return body;
}

function sendError(res, error) {
  const status = Number(error.status) || 502;
  let message = error.message || "Nie udało się pobrać danych.";

  if ([401, 403].includes(status)) {
    message = "Klucz API jest nieprawidłowy albo nie ma dostępu do tych danych.";
  }

  if (status === 429) {
    message = "Wykorzystano limit zapytań API. Poczekaj na odnowienie limitu.";
  }

  res.status(status).json({
    error: message,
    code: error.code || "upstream_error"
  });
}

function normalizeStanding(row, index) {
  return {
    position: row.league_rank ?? row.group_rank ?? row.conference_rank ?? index + 1,
    group: row.group || null,
    team: row.team?.name || row.team_name || "Nieznana drużyna",
    played: row.games_played ?? row.played ?? 0,
    won: row.wins ?? row.won ?? 0,
    drawn: row.draws ?? row.drawn ?? 0,
    lost: row.losses ?? row.lost ?? 0,
    goalsFor: row.goals_for ?? 0,
    goalsAgainst: row.goals_against ?? 0,
    goalDifference: row.goal_difference ??
      ((row.goals_for ?? 0) - (row.goals_against ?? 0)),
    points: row.points ?? 0,
    qualification: row.qualification || null
  };
}

function normalizeMatch(match) {
  const homeScore = Number.isFinite(match.home_score)
    ? match.home_score
    : null;

  const awayScore = Number.isFinite(match.away_score)
    ? match.away_score
    : null;

  return {
    id: match.game_id,
    league: match.league,
    season: match.season_label || match.season || null,
    date: match.date,
    startTime: match.start_time,
    status: match.status,
    statusDetail:
      typeof match.status_detail === "string" &&
      !match.status_detail.toLowerCase().includes("premium")
        ? match.status_detail
        : null,
    clock:
      typeof match.clock === "string" &&
      !match.clock.toLowerCase().includes("premium")
        ? match.clock
        : null,
    home: match.home_team?.name || "Gospodarze",
    homeAbbreviation: match.home_team?.abbreviation || null,
    away: match.away_team?.name || "Goście",
    awayAbbreviation: match.away_team?.abbreviation || null,
    homeScore,
    awayScore,
    venue: match.venue?.name || null,
    venueCity: match.venue?.city || null,
    venueCountry: match.venue?.country || null,
    round: match.round || null,
    leg: match.leg ?? null,
    neutralSite: match.neutral_site === true,
    originalDate: match.original_date || null,
    decidedIn: match.decided_in || null,
    winner: match.winner || null,
    penaltyScores: match.penalty_scores || null,
    aggregateScores: match.aggregate_scores || null
  };
}

// Odczytuje RSS z uwzględnieniem kodowania znaków.
function decodeFeedBuffer(buffer, contentType) {
  const raw = Buffer.from(buffer);
  const beginning = raw.subarray(0, 500).toString("ascii");

  const headerCharset = contentType?.match(/charset=["']?([^;"'\s]+)/i)?.[1];
  const xmlCharset = beginning.match(/encoding=["']([^"']+)["']/i)?.[1];
  const declaredCharset = headerCharset || xmlCharset || "utf-8";

  const encodings = [...new Set([
    declaredCharset,
    "utf-8",
    "windows-1250",
    "iso-8859-2"
  ])];

  let bestText = "";
  let bestScore = Infinity;

  for (const encoding of encodings) {
    try {
      const text = new TextDecoder(encoding).decode(raw);
      const replacements = (text.match(/\uFFFD/g) || []).length;

      if (replacements < bestScore) {
        bestText = text;
        bestScore = replacements;
      }

      if (replacements === 0) break;
    } catch {
      // Nieobsługiwane kodowanie: sprawdzamy następne.
    }
  }

  return bestText;
}

function decodeXml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const number = parseInt(code, 16);
      return Number.isFinite(number) ? String.fromCodePoint(number) : "";
    })
    .replace(/&#([0-9]+);/g, (_, code) => {
      const number = parseInt(code, 10);
      return Number.isFinite(number) ? String.fromCodePoint(number) : "";
    })
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function getXmlTag(block, name) {
  const expression = new RegExp(
    `<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`,
    "i"
  );

  const match = block.match(expression);
  return match ? decodeXml(match[1]) : "";
}

// STATUS SERWERA
app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    app: "LIGIVO",
    provider: "api-ninjas",
    keyConfigured: Boolean(process.env.API_NINJAS_KEY),
    newsConfigured: Boolean(process.env.RSS_FEED_URL)
  });
});

// LISTA LIG
app.get("/api/leagues", (req, res) => {
  res.json(
    Object.entries(LEAGUES).map(([id, league]) => ({ id, ...league }))
  );
});

// TABELA LIGI
app.get("/api/standings/:league", async (req, res) => {
  const league = req.params.league;

  if (!LEAGUES[league]) {
    return res.status(404).json({ error: "Nie znaleziono takiej ligi." });
  }

  try {
    const data = await cached(
      `standings:${league}`,
      ttl("CACHE_STANDINGS_SECONDS", 900),
      () => apiNinjas("soccerstandings", { league })
    );

    if (!Array.isArray(data)) {
      return res.status(502).json({
        error: "API zwróciło nieoczekiwany format tabeli."
      });
    }

    const table = data
      .map(normalizeStanding)
      .sort((a, b) => Number(a.position) - Number(b.position));

    res.json({
      league,
      leagueName: LEAGUES[league].name,
      season: data[0]?.season_label || "Bieżący sezon",
      table
    });
  } catch (error) {
    sendError(res, error);
  }
});

// POJEDYNCZY MECZ - CENTRUM MECZOWE
app.get("/api/match/:league/:gameId", async (req, res) => {
  const { league, gameId } = req.params;

  if (!LEAGUES[league]) {
    return res.status(404).json({
      error: "Nie znaleziono takich rozgrywek."
    });
  }

  if (!/^[a-zA-Z0-9_-]{3,100}$/.test(gameId)) {
    return res.status(400).json({
      error: "Nieprawidłowy identyfikator meczu."
    });
  }

  try {
    const data = await cached(
      `match:${league}:${gameId}`,
      ttl("CACHE_MATCH_DETAILS_SECONDS", 180),
      () => apiNinjas("soccermatches", { game_id: gameId })
    );

    if (!Array.isArray(data)) {
      return res.status(502).json({
        error: "API zwróciło nieoczekiwany format szczegółów meczu."
      });
    }

    const match = data.find(item => item.game_id === gameId);

    if (!match) {
      return res.status(404).json({
        error: "Nie znaleziono szczegółów tego spotkania."
      });
    }

    if (match.league && match.league !== league) {
      return res.status(404).json({
        error: "Mecz nie należy do wybranych rozgrywek."
      });
    }

    res.json({
      leagueName: LEAGUES[league].name,
      match: normalizeMatch(match)
    });
  } catch (error) {
    sendError(res, error);
  }
});

// MECZE W WYBRANYM DNIU
app.get("/api/matches/:league", async (req, res) => {
  const league = req.params.league;

  if (!LEAGUES[league]) {
    return res.status(404).json({
      error: "Nie znaleziono takiej ligi."
    });
  }

  const date = String(
    req.query.date || new Date().toISOString().slice(0, 10)
  );

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({
      error: "Data musi mieć format RRRR-MM-DD."
    });
  }

  try {
    const data = await cached(
      `matches:${league}:${date}`,
      ttl("CACHE_MATCHES_SECONDS", 180),
      () => apiNinjas("soccermatches", { league, date })
    );

    if (!Array.isArray(data)) {
      return res.status(502).json({
        error: "API zwróciło nieoczekiwany format meczów."
      });
    }

    res.json({
      league,
      leagueName: LEAGUES[league].name,
      date,
      matches: data.map(normalizeMatch)
    });
  } catch (error) {
    sendError(res, error);
  }
});

// KLUBY
app.get("/api/clubs/:league", async (req, res) => {
  const league = req.params.league;

  if (!LEAGUES[league]) {
    return res.status(404).json({
      error: "Nie znaleziono takiej ligi."
    });
  }

  try {
    const data = await cached(
      `clubs:${league}`,
      ttl("CACHE_CLUBS_SECONDS", 21600),
      () => apiNinjas("soccerclubs", { league })
    );

    if (!Array.isArray(data)) {
      return res.status(502).json({
        error: "API zwróciło nieoczekiwany format klubów."
      });
    }

    res.json({
      league,
      clubs: data
        .map(club => ({
          id: club.team_id,
          name: club.name,
          abbreviation: club.abbreviation || "",
          venue: club.venue?.name || ""
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
    });
  } catch (error) {
    sendError(res, error);
  }
});

function normalizeTeamKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

async function findClub(league, requestedTeam) {
  const clubs = await cached(
    `clubs-source:${league}`,
    ttl("CACHE_CLUBS_SECONDS", 21600),
    () => apiNinjas("soccerclubs", { league })
  );

  if (!Array.isArray(clubs)) {
    throw new Error("API zwróciło nieoczekiwany format listy klubów.");
  }

  const requested = normalizeTeamKey(requestedTeam);

  return clubs.find(club =>
    normalizeTeamKey(club.team_id) === requested ||
    normalizeTeamKey(club.name) === requested ||
    normalizeTeamKey(club.abbreviation) === requested ||
    normalizeTeamKey(club.short_name) === requested
  ) || null;
}

// ZAWODNICY KLUBU
app.get("/api/players/:league/:team", async (req, res) => {
  const { league, team } = req.params;

  if (!LEAGUES[league]) {
    return res.status(404).json({
      error: "Nie znaleziono takiej ligi."
    });
  }

  try {
    const club = await findClub(league, team);

    if (!club) {
      return res.status(404).json({
        error: "Nie znaleziono klubu na liście tej ligi.",
        code: "club_not_found"
      });
    }

    const data = await cached(
      `players:${league}:${club.team_id}`,
      ttl("CACHE_PLAYERS_SECONDS", 21600),
      () => apiNinjas("soccerplayers", {
        league,
        team: club.team_id
      })
    );

    if (!Array.isArray(data)) {
      return res.status(502).json({
        error: "API zwróciło nieoczekiwany format składu."
      });
    }

    const correctPlayers = data.filter(player =>
      player.team?.team_id === club.team_id
    );

    res.json({
      league,
      team: club.name,
      teamId: club.team_id,
      players: correctPlayers.map(player => {
        const birthDate = player.birth_date || null;
        let age = null;

        if (birthDate) {
          const birth = new Date(`${birthDate}T00:00:00`);

          if (!Number.isNaN(birth.getTime())) {
            const today = new Date();

            age = today.getFullYear() - birth.getFullYear();

            const birthdayHasPassed =
              today.getMonth() > birth.getMonth() ||
              (
                today.getMonth() === birth.getMonth() &&
                today.getDate() >= birth.getDate()
              );

            if (!birthdayHasPassed) age--;
            if (age < 0 || age > 100) age = null;
          }
        }

        return {
          id: player.player_id,
          name: player.name,
          position: player.position || "—",
          number: player.jersey_number || "—",
          nationality: player.nationality || "",
          birthDate,
          age,
          heightCm: player.height_cm || null,
          weightKg: player.weight_kg || null,
          status: player.roster_status || ""
        };
      })
    });
  } catch (error) {
    sendError(res, error);
  }
});

// WIADOMOŚCI RSS
app.get("/api/news", async (req, res) => {
  const feedUrl = process.env.RSS_FEED_URL;

  if (!feedUrl) {
    return res.json({
      configured: false,
      items: []
    });
  }

  try {
    const items = await cached(
      "news",
      ttl("CACHE_NEWS_SECONDS", 900),
      async () => {
        const parsedUrl = new URL(feedUrl);

        if (!["http:", "https:"].includes(parsedUrl.protocol)) {
          throw new Error("Nieprawidłowy adres RSS.");
        }

        const response = await fetch(parsedUrl, {
          signal: AbortSignal.timeout(10000)
        });

        if (!response.ok) {
          throw new Error(`Kanał RSS zwrócił HTTP ${response.status}`);
        }

        const buffer = await response.arrayBuffer();

        const xml = decodeFeedBuffer(
          buffer,
          response.headers.get("content-type")
        );

        const feedTitle = getXmlTag(xml, "title") || parsedUrl.hostname;

        const blocks = [
          ...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)
        ].map(match => match[2]);

        return blocks.slice(0, 8).map(block => {
          const atomLink = block.match(
            /<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i
          );

          const link = atomLink
            ? decodeXml(atomLink[1])
            : getXmlTag(block, "link");

          let safeLink = "";

          try {
            const candidate = new URL(link, parsedUrl);

            if (["http:", "https:"].includes(candidate.protocol)) {
              safeLink = candidate.href;
            }
          } catch {
            // Pomijamy nieprawidłowy adres artykułu.
          }

          return {
            title: getXmlTag(block, "title") || "Wiadomość piłkarska",
            link: safeLink,
            date:
              getXmlTag(block, "pubDate") ||
              getXmlTag(block, "updated") ||
              getXmlTag(block, "published") ||
              null,
            source: feedTitle,
            excerpt:
              getXmlTag(block, "description") ||
              getXmlTag(block, "summary")
          };
        }).filter(item => item.link);
      }
    );

    res.json({
      configured: true,
      items
    });
  } catch (error) {
    console.error("Błąd RSS:", error.message);

    res.status(502).json({
      configured: true,
      error: "Nie udało się odczytać kanału RSS.",
      items: []
    });
  }
});
// HERBY KLUBÓW - POBIERANIE PRZEZ SERWER
app.get("/api/logos", async (req, res) => {
  const espnLeagues = {
    epl: "eng.1",
    laliga: "esp.1",
    bundesliga: "ger.1",
    seriea: "ita.1",
    ligue1: "fra.1",
    ucl: "uefa.champions"
  };

  try {
    const results = await Promise.all(
      Object.entries(espnLeagues).map(async ([league, espnLeague]) => {
        const data = await cached(
          `logos:${league}`,
          21600,
          async () => {
            const response = await fetch(
              `https://site.api.espn.com/apis/site/v2/sports/soccer/${espnLeague}/teams`,
              { signal: AbortSignal.timeout(12000) }
            );

            if (!response.ok) {
              throw new Error(`ESPN HTTP ${response.status}`);
            }

            const json = await response.json();
            const teams =
              json.sports?.[0]?.leagues?.[0]?.teams || [];

            return teams.map(item => {
              const team = item.team || item;

              return {
                name: team.displayName || team.name || "",
                shortName: team.shortDisplayName || "",
                abbreviation: team.abbreviation || "",
                logo:
                  team.logos?.[0]?.href ||
                  team.logo ||
                  ""
              };
            }).filter(team => team.name && team.logo);
          }
        );

        return [league, data];
      })
    );

    res.json({
      ok: true,
      leagues: Object.fromEntries(results)
    });
  } catch (error) {
    console.error("Błąd pobierania herbów:", error.message);

    res.status(502).json({
      ok: false,
      error: "Nie udało się pobrać herbów klubów."
    });
  }
});
// STRONA GŁÓWNA
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`LIGIVO działa: http://localhost:${PORT}`);
  console.log(
    `Klucz API: ${
      process.env.API_NINJAS_KEY
        ? "skonfigurowany"
        : "brak - dodaj do .env"
    }`
  );
});
