
const state = {
  leagues: [],
  matches: [],
  matchLeague: "epl",
  tableLeague: "epl",
  date: new Date().toLocaleDateString("en-CA"),
  table: [],
  standingsData: null,
  clubs: [],
  selectedClub: null,
  selectedPlayers: []
};

const $ = selector => document.querySelector(selector);
const clubLogos = new Map();

function decodeHtml(value) {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = String(value ?? "");
  return textarea.value;
}

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}[c]));

async function api(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Błąd serwera (${response.status})`);
  return data;
}

function showToast(message) {
  const toast = $("#toast");
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 3500);
}

function leagueName(id) {
  return state.leagues.find(x => x.id === id)?.name || id;
}

/* FLAGI LIG - OBRAZKI */

function leagueFlag(id) {
  const flags = {
    epl: "gb-eng",
    laliga: "es",
    bundesliga: "de",
    seriea: "it",
    ligue1: "fr"
  };

  if (id === "ucl") {
    return `<span class="league-flag-text">LM</span>`;
  }

  const code = flags[id];

  if (!code) return "";

  return `
    <img
      src="https://flagcdn.com/w40/${code}.png"
      alt=""
      class="league-flag-img"
      loading="lazy"
    >
  `;
}

function leagueLabelMarkup(id, name = leagueName(id), extraClass = "") {
  return `
    <span class="league-label ${esc(extraClass)}">
      <span class="league-flag" aria-hidden="true">${leagueFlag(id)}</span>
      <span>${esc(name)}</span>
    </span>
  `;
}

function decorateTicker() {
  const aliases = {
    "PREMIER LEAGUE": "epl",
    "LA LIGA": "laliga",
    "BUNDESLIGA": "bundesliga",
    "SERIE A": "seriea",
    "LIGUE 1": "ligue1",
    "LIGA MISTRZÓW": "ucl"
  };

  document.querySelectorAll(".ticker span:not(.ticker-label)").forEach(item => {
    const id = aliases[item.textContent.trim().toUpperCase()];
    if (!id || item.dataset.flagAdded) return;

    item.innerHTML = `
      <span class="ticker-flag" aria-hidden="true">${leagueFlag(id)}</span>
      ${esc(item.textContent)}
    `;
    item.dataset.flagAdded = "true";
  });
}

function normalizeTeamName(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
}

function initials(name) {
  return String(name || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map(x => x[0] || "")
    .join("")
    .toUpperCase();
}

function positionName(position) {
  const positions = { G: "GK", D: "ŚO", M: "ŚP", F: "N" };
  const key = String(position || "").trim().toUpperCase();
  return positions[key] || position || "Brak danych";
}

/* HERBY KLUBOW */

function findClubLogo(name) {
  const wanted = normalizeTeamName(name);

  if (!wanted) return null;

  if (clubLogos.has(wanted)) {
    return clubLogos.get(wanted);
  }

  for (const [key, url] of clubLogos.entries()) {
    if (!key || key.length < 5) continue;

    if (key.includes(wanted) || wanted.includes(key)) {
      return url;
    }
  }

  return null;
}

function clubLogoMarkup(name, className) {
  const logo = findClubLogo(name);
  const fallback = esc(initials(name));

  if (!logo) {
    return `<span class="${className}">${fallback}</span>`;
  }

  return `
    <span class="${className} has-logo">
      <img
        src="${esc(logo)}"
        alt="${esc(name)}"
        loading="lazy"
        onload="this.nextElementSibling.style.display='none'"
        onerror="this.remove()"
      >
      <span class="club-logo-fallback">${fallback}</span>
    </span>
  `;
}

async function loadClubLogos() {
  try {
    const data = await api("/api/logos");

    if (!data.ok || !data.leagues) {
      throw new Error("Serwer nie zwrócił herbów klubów.");
    }

    clubLogos.clear();

    Object.values(data.leagues).forEach(teams => {
      if (!Array.isArray(teams)) return;

      teams.forEach(team => {
        if (!team.logo) return;

        const names = [
          team.name,
          team.shortName,
          team.abbreviation
        ];

        names.forEach(name => {
          const key = normalizeTeamName(name);

          if (key) {
            clubLogos.set(key, team.logo);
          }
        });
      });
    });

    console.log(
      `LIGIVO: załadowano herby dla ${clubLogos.size} nazw klubów.`
    );

    if (state.matches.length) {
      renderMatches(state.matches);
    }

    if (state.standingsData) {
      renderTable(state.standingsData);
    }

    if (state.selectedClub) {
      renderClubProfile(
        state.selectedClub,
        state.selectedPlayers || []
      );
    }

  } catch (error) {
    console.error("LIGIVO: błąd pobierania herbów:", error);
    showToast("Nie udało się pobrać herbów klubów.");
  }
}

function renderLeagueButtons() {
  $("#match-leagues").innerHTML = state.leagues.map(l =>
    `<button class="league-pill ${l.id === state.matchLeague ? "active" : ""}" data-match-league="${esc(l.id)}">
      <span class="league-flag" aria-hidden="true">${leagueFlag(l.id)}</span>
      <span>${esc(l.name)}</span>
    </button>`
  ).join("");

  $("#table-leagues").innerHTML = state.leagues.map(l =>
    `<button class="league-pill ${l.id === state.tableLeague ? "active" : ""}" data-table-league="${esc(l.id)}">
      <span class="league-flag" aria-hidden="true">${leagueFlag(l.id)}</span>
      <span>${esc(l.name)}</span>
    </button>`
  ).join("");

  document.querySelectorAll("[data-match-league]").forEach(button => {
    button.addEventListener("click", () => {
      state.matchLeague = button.dataset.matchLeague;
      renderLeagueButtons();
      loadMatches();
    });
  });

  document.querySelectorAll("[data-table-league]").forEach(button => {
    button.addEventListener("click", () => {
      state.tableLeague = button.dataset.tableLeague;
      renderLeagueButtons();
      loadStandings();
    });
  });
}

function formatTime(value) {
  if (!value) return "--:--";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--:--";

  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function formatDate(value) {
  return new Intl.DateTimeFormat("pl-PL", {
    day: "2-digit",
    month: "long",
    year: "numeric"
  }).format(new Date(`${value}T12:00:00`));
}

function statusText(match) {
  if (match.status === "final") return { label: "KONIEC", cls: "finished" };
  if (match.status === "in_progress") return { label: match.clock || "W TRAKCIE", cls: "live" };
  if (match.status === "postponed") return { label: "PRZEŁOŻONY", cls: "scheduled" };
  if (match.status === "canceled") return { label: "ODWOŁANY", cls: "finished" };
  if (match.status === "suspended") return { label: "PRZERWANY", cls: "live" };
  return { label: "ZAPLANOWANY", cls: "scheduled" };
}

function renderMatches(matches) {
  const host = $("#match-list");
  state.matches = matches || [];

  if (!matches.length) {
    host.innerHTML = `<div class="empty-state">Brak spotkań w wybranych rozgrywkach w dniu ${esc(formatDate(state.date))}.</div>`;
    return;
  }

  host.innerHTML = matches.map(match => {
    const status = statusText(match);
    const scored = match.homeScore !== null && match.awayScore !== null;

    return `
      <article class="match-card">
        <div class="match-time">
          ${leagueLabelMarkup(state.matchLeague)}
          <strong>${esc(formatTime(match.startTime))}</strong>
          <span>${esc(match.round || "Rozgrywki")}</span>
        </div>

        <div class="match-teams">
          <div class="team-name home match-team-line">
            ${clubLogoMarkup(match.home, "match-team-badge")}
            <span>${esc(match.home)}</span>
          </div>

          <div class="score-box">
            ${scored ? `${esc(match.homeScore)} : ${esc(match.awayScore)}` : "VS"}
            <small>${scored ? "WYNIK" : "GODZINA MECZU"}</small>
          </div>

          <div class="team-name match-team-line">
            ${clubLogoMarkup(match.away, "match-team-badge")}
            <span>${esc(match.away)}</span>
          </div>
        </div>

        <div class="match-status ${status.cls}">${esc(status.label)}</div>
      </article>
    `;
  }).join("");
}

async function loadMatches() {
  const host = $("#match-list");
  host.innerHTML = `<div class="loading-state">Pobieranie spotkań...</div>`;

  try {
    const data = await api(
      `/api/matches/${encodeURIComponent(state.matchLeague)}?date=${encodeURIComponent(state.date)}`
    );

    renderMatches(data.matches || []);

    $("#match-note").textContent =
      `Rozgrywki: ${data.leagueName}. Data: ${formatDate(state.date)}. Darmowy plan może nie pokazywać wyniku i minuty w trakcie meczu.`;
  } catch (error) {
    host.innerHTML = `<div class="empty-state">${esc(error.message)}<br><br>Sprawdź klucz API w pliku .env i uruchom ponownie serwer.</div>`;
    $("#match-note").textContent = "Nie udało się pobrać spotkań.";
  }
}

function renderTable(data) {
  state.standingsData = data;
  const rows = data.table || [];

  if (!rows.length) {
    $("#table-body").innerHTML =
      `<tr><td colspan="10" class="loading-cell">Brak danych tabeli.</td></tr>`;
    return;
  }

  $("#table-body").innerHTML = rows.map(r => `
    <tr>
      <td><span class="position ${Number(r.position) <= 4 ? "top" : ""}">${esc(r.position)}</span></td>
      <td>
        <span class="team-cell clickable-team" data-team-name="${esc(r.team)}"
          title="Kliknij, aby zobaczyć profil klubu">
          ${clubLogoMarkup(r.team, "team-badge")}
          ${esc(r.team)}
          ${r.group ? ` <small>(${esc(r.group)})</small>` : ""}
        </span>
      </td>
      <td>${esc(r.played)}</td>
      <td>${esc(r.won)}</td>
      <td>${esc(r.drawn)}</td>
      <td>${esc(r.lost)}</td>
      <td>${esc(r.goalsFor)}</td>
      <td>${esc(r.goalsAgainst)}</td>
      <td>${Number(r.goalDifference) > 0 ? "+" : ""}${esc(r.goalDifference)}</td>
      <td class="points">${esc(r.points)}</td>
    </tr>
  `).join("");

  $("#table-title").innerHTML = leagueLabelMarkup(
    state.tableLeague,
    data.leagueName || leagueName(state.tableLeague),
    "table-title-label"
  );

  $("#table-season").textContent = data.season || "Bieżący sezon";
  $("#season-label").textContent = String(data.season || "BIEŻĄCY SEZON").toUpperCase();

  state.table = rows;
  renderStats(rows, data.leagueName || leagueName(state.tableLeague));
}

function renderStats(rows, name) {
  const played = rows.reduce((sum, row) => sum + Number(row.played || 0), 0);
  const goals = rows.reduce((sum, row) => sum + Number(row.goalsFor || 0), 0);

  const attack = [...rows].sort((a, b) => Number(b.goalsFor) - Number(a.goalsFor))[0];
  const defence = [...rows].sort((a, b) => Number(a.goalsAgainst) - Number(b.goalsAgainst))[0];

  const cards = [
    ["DRUŻYNY", rows.length, name],
    ["MECZE DRUŻYN ŁĄCZNIE", played, "Suma występów wszystkich zespołów"],
    ["STRZELONE GOLE", goals, "Suma goli w tabeli"],
    ["NAJLEPSZY ATAK", attack?.team || "—", attack ? `${attack.goalsFor} zdobytych goli` : "Brak danych"],
    ["NAJLEPSZA OBRONA", defence?.team || "—", defence ? `${defence.goalsAgainst} straconych goli` : "Brak danych"],
    ["LIDER", rows[0]?.team || "—", rows[0] ? `${rows[0].points} punktów` : "Brak danych"]
  ];

  $("#stats-grid").innerHTML = cards.map(([label, value, note], index) => `
    <article class="stat-card">
      <span>${esc(label)}</span>
      <strong>${esc(value)}</strong>
      <small>
        ${index === 0 ? leagueLabelMarkup(state.tableLeague, note, "stats-league-label") : esc(note)}
      </small>
    </article>
  `).join("");
}

async function loadStandings() {
  $("#table-body").innerHTML =
    `<tr><td colspan="10" class="loading-cell">Pobieranie tabeli...</td></tr>`;

  $("#stats-grid").innerHTML = `
    <div class="stat-card">
      <span>ŁADOWANIE</span><strong>—</strong>
      <small>Pobieranie danych ligi</small>
    </div>`;

  try {
    const data = await api(`/api/standings/${encodeURIComponent(state.tableLeague)}`);
    renderTable(data);
  } catch (error) {
    $("#table-body").innerHTML =
      `<tr><td colspan="10" class="loading-cell">${esc(error.message)}</td></tr>`;
    $("#stats-grid").innerHTML =
      `<div class="news-empty">Nie udało się pobrać statystyk. Sprawdź klucz API.</div>`;
  }
}

function findStanding(teamName) {
  const wanted = normalizeTeamName(teamName);

  return state.table.find(row =>
    normalizeTeamName(row.team) === wanted
  ) || state.table.find(row => {
    const candidate = normalizeTeamName(row.team);
    return candidate.includes(wanted) || wanted.includes(candidate);
  });
}

/* PROFIL ZAWODNIKA */

function ensurePlayerModal() {
  if ($("#player-modal")) return;

  document.body.insertAdjacentHTML("beforeend", `
    <div class="player-modal" id="player-modal" aria-hidden="true">
      <div class="player-modal-backdrop" data-close-player></div>
      <section class="player-modal-card" role="dialog" aria-modal="true" aria-labelledby="player-modal-name">
        <button class="player-modal-close" type="button" aria-label="Zamknij" data-close-player>×</button>
        <div id="player-modal-content"></div>
      </section>
    </div>
  `);

  $("#player-modal").addEventListener("click", event => {
    if (event.target.closest("[data-close-player]")) closePlayerProfile();
  });
}

function calculatePlayerAge(birthDate) {
  if (!birthDate) return null;

  const birth = new Date(`${birthDate}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return null;

  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();

  const birthdayHasPassed =
    today.getMonth() > birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() >= birth.getDate());

  if (!birthdayHasPassed) age--;

  return age >= 0 && age < 100 ? age : null;
}

function formatPlayerBirthDate(value) {
  if (!value) return "Brak danych";

  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "Brak danych";

  return new Intl.DateTimeFormat("pl-PL", {
    day: "2-digit",
    month: "long",
    year: "numeric"
  }).format(date);
}

function openPlayerProfile(player) {
  ensurePlayerModal();

  const club = state.selectedClub;
  const name = player.name || "Nieznany zawodnik";
  const currentLeague = $("#club-league").value;

  const age = player.age !== null && player.age !== undefined && Number.isFinite(Number(player.age))
    ? Number(player.age)
    : calculatePlayerAge(player.birthDate);

  const facts = [
    ["NUMER", player.number ?? "—"],
    ["POZYCJA", positionName(player.position)],
    ["WIEK", age === null ? "Brak danych" : `${age} lat`],
    ["NARODOWOŚĆ", player.nationality || "Brak danych"],
    ["WZROST", player.heightCm ? `${player.heightCm} cm` : "Brak danych"],
    ["WAGA", player.weightKg ? `${player.weightKg} kg` : "Brak danych"],
    ["DATA URODZENIA", formatPlayerBirthDate(player.birthDate)]
  ];

  $("#player-modal-content").innerHTML = `
    <div class="player-profile">
      <div class="player-profile-avatar">${esc(initials(name))}</div>
      <span class="player-profile-photo-note">Zdjęcie niedostępne w obecnym źródle danych</span>
      <span class="player-profile-kicker">PROFIL ZAWODNIKA</span>
      <h2 id="player-modal-name">${esc(name)}</h2>
      <p class="player-profile-club">${esc(club?.name || "Nieznany klub")}</p>

      <div class="player-profile-league">
        ${leagueLabelMarkup(currentLeague)}
      </div>

      <div class="player-profile-facts">
        ${facts.map(([label, value]) => `
          <div class="player-profile-fact">
            <span>${esc(label)}</span><strong>${esc(value)}</strong>
          </div>
        `).join("")}
      </div>
    </div>`;

  const modal = $("#player-modal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("player-modal-open");
}

function closePlayerProfile() {
  const modal = $("#player-modal");
  if (!modal) return;

  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("player-modal-open");
}

function renderClubProfile(club, players) {
  state.selectedPlayers = players;

  const standing = findStanding(club.name);
  const leagueId = $("#club-league").value;
  const league = leagueName(leagueId);

  const profile = `
    <div class="club-profile">
      <div class="club-profile-top">
        ${clubLogoMarkup(club.name, "club-profile-badge")}

        <div class="club-profile-heading">
          <span class="club-profile-kicker">PROFIL KLUBU</span>
          <h3>${esc(club.name)}</h3>
          <div class="club-profile-league">
            ${leagueLabelMarkup(leagueId, league)}
          </div>
          <p>${esc(club.abbreviation || "Klub piłkarski")}</p>
        </div>
      </div>

      <div class="club-profile-facts">
        <div class="club-fact"><span>POZYCJA W TABELI</span><strong>${standing ? `#${esc(standing.position)}` : "—"}</strong></div>
        <div class="club-fact"><span>PUNKTY</span><strong>${standing ? esc(standing.points) : "—"}</strong></div>
        <div class="club-fact"><span>ROZEGRANE MECZE</span><strong>${standing ? esc(standing.played) : "—"}</strong></div>
        <div class="club-fact"><span>ZWYCIĘSTWA</span><strong>${standing ? esc(standing.won) : "—"}</strong></div>
        <div class="club-fact"><span>REMISY</span><strong>${standing ? esc(standing.drawn) : "—"}</strong></div>
        <div class="club-fact"><span>PORAŻKI</span><strong>${standing ? esc(standing.lost) : "—"}</strong></div>
      </div>

      <div class="club-profile-stadium">
        <span>STADION</span>
        <strong>${esc(club.venue || "Brak danych w API")}</strong>
      </div>

      <div class="club-squad-heading">
        <div>
          <span class="club-profile-kicker">KADRA ZESPOŁU</span>
          <h4>Skład zawodników</h4>
        </div>
        <span class="club-player-count">${players.length} zawodników</span>
      </div>
    </div>`;

  const squad = players.length
    ? `<div class="club-players">${players.map((player, index) => `
        <button class="player-card player-card-clickable" type="button"
          data-player-index="${index}" title="Kliknij, aby zobaczyć profil zawodnika">
          <span class="player-number">${esc(player.number ?? "—")}</span>
          <span class="player-info">
            <strong>${esc(player.name || "Nieznany zawodnik")}</strong>
            <small>${esc(positionName(player.position))}${player.age ? ` · ${esc(player.age)} lat` : ""}${player.nationality ? ` · ${esc(player.nationality)}` : ""}</small>
          </span>
          <span class="player-card-arrow">›</span>
        </button>`).join("")}</div>`
    : `<div class="news-empty">Dostawca API nie zwrócił składu dla tego klubu.</div>`;

  $("#squad-grid").innerHTML = profile + squad;
}

async function loadSquad() {
  const league = $("#club-league").value;
  const team = $("#club-select").value;
  const host = $("#squad-grid");

  if (!league || !team) {
    host.innerHTML = `<div class="news-empty">Wybierz klub, aby zobaczyć profil.</div>`;
    return;
  }

  const club = state.clubs.find(item => item.name === team);

  if (!club) {
    host.innerHTML = `<div class="news-empty">Nie znaleziono danych wybranego klubu.</div>`;
    return;
  }

  state.selectedClub = club;
  state.selectedPlayers = [];
  host.innerHTML = `<div class="loading-state">Pobieranie profilu i składu...</div>`;

  try {
    const data = await api(
      `/api/players/${encodeURIComponent(league)}/${encodeURIComponent(club.name)}`
    );

    renderClubProfile(club, data.players || []);
  } catch (error) {
    renderClubProfile(club, []);
    showToast(error.message);
  }
}

async function loadClubs(selectedTeamName = null) {
  const league = $("#club-league").value;
  const select = $("#club-select");
  const host = $("#squad-grid");

  select.innerHTML = `<option value="">Ładowanie klubów...</option>`;
  host.innerHTML = `<div class="loading-state">Pobieranie listy klubów...</div>`;

  try {
    const data = await api(`/api/clubs/${encodeURIComponent(league)}`);
    state.clubs = data.clubs || [];

    if (!state.clubs.length) {
      select.innerHTML = `<option value="">Brak klubów</option>`;
      host.innerHTML = `<div class="news-empty">Nie znaleziono klubów.</div>`;
      return;
    }

    select.innerHTML = state.clubs.map(club =>
      `<option value="${esc(club.name)}">${esc(club.name)}</option>`
    ).join("");

    if (selectedTeamName) {
      const wanted = normalizeTeamName(selectedTeamName);

      let match = [...select.options].find(option =>
        normalizeTeamName(option.value) === wanted
      );

      if (!match) {
        match = [...select.options].find(option => {
          const candidate = normalizeTeamName(option.value);
          return candidate.includes(wanted) || wanted.includes(candidate);
        });
      }

      if (!match) {
        host.innerHTML = `<div class="news-empty">Nie znaleziono klubu "${esc(selectedTeamName)}" na liście dostawcy. Wybierz go ręcznie z listy.</div>`;
        return;
      }

      select.value = match.value;
    }

    await loadSquad();
  } catch (error) {
    select.innerHTML = `<option value="">Nie udało się pobrać klubów</option>`;
    host.innerHTML = `<div class="news-empty">${esc(error.message)}</div>`;
  }
}

async function openTeamProfile(teamName) {
  $("#club-league").value = state.tableLeague;
  $("#clubs").scrollIntoView({ behavior: "smooth", block: "start" });
  showToast(`Otwieranie profilu: ${teamName}`);
  await loadClubs(teamName);
}

async function loadNews() {
  const host = $("#news-grid");

  try {
    const data = await api("/api/news");

    if (!data.configured) {
      host.innerHTML = `<div class="news-empty">Kanał RSS nie został skonfigurowany. Dodaj adres RSS do RSS_FEED_URL w pliku .env.</div>`;
      return;
    }

    if (!data.items?.length) {
      host.innerHTML = `<div class="news-empty">Nie znaleziono wiadomości w podłączonym kanale RSS.</div>`;
      return;
    }

    host.innerHTML = data.items.map(item => `
      <article class="news-card">
        <span class="news-source">${esc(item.source)}</span>
        <h3>${esc(decodeHtml(item.title))}</h3>
        ${item.excerpt ? `<p>${esc(decodeHtml(item.excerpt))}</p>` : ""}
        <a href="${esc(item.link)}" target="_blank" rel="noopener noreferrer">CZYTAJ U ŹRÓDŁA ↗</a>
      </article>
    `).join("");
  } catch (error) {
    host.innerHTML = `<div class="news-empty">${esc(error.message)}</div>`;
  }
}

async function loadHealth() {
  try {
    const data = await api("/api/health");

    $("#api-status").textContent = data.keyConfigured
      ? "SERWER ONLINE · API SKONFIGUROWANE"
      : "SERWER ONLINE · BRAK KLUCZA API";

    if (!data.keyConfigured) {
      showToast("Dodaj klucz API do pliku .env.");
    }
  } catch {
    $("#api-status").textContent = "SERWER NIEDOSTĘPNY";
  }
}

function changeDate(days) {
  const date = new Date(`${state.date}T12:00:00`);
  date.setDate(date.getDate() + days);
  state.date = date.toLocaleDateString("en-CA");
  $("#match-date").value = state.date;
  loadMatches();
}

/* STYLE DODATKOWE */

function addClubStyles() {
  const style = document.createElement("style");

  style.textContent = `
    .clickable-team { cursor:pointer; transition:color .2s ease; }
    .clickable-team:hover { color:#d6ad62; }

    .team-badge {
      display:inline-flex; position:relative; align-items:center;
      justify-content:center; flex:0 0 30px; width:30px; height:30px;
      vertical-align:middle; overflow:hidden; border-radius:50%;
      background:rgba(255,255,255,.08); color:#e4bd76;
      font-size:10px; font-weight:800;
    }
    .team-badge img {
      position:absolute; inset:2px; width:calc(100% - 4px);
      height:calc(100% - 4px); object-fit:contain; z-index:2;
    }
    .club-logo-fallback {
      display:grid; place-items:center; width:100%; height:100%;
    }

    /* FLAGI LIG */
    .league-label {
      display:inline-flex;
      align-items:center;
      gap:7px;
      width:max-content;
      max-width:100%;
      color:inherit;
      font-size:11px;
      font-weight:700;
      line-height:1.4;
      white-space:normal;
    }

    .league-flag {
      display:inline-flex;
      align-items:center;
      justify-content:center;
      flex:0 0 24px;
      width:24px;
      height:17px;
      overflow:hidden;
    }

    .league-flag-img {
      display:block;
      width:24px;
      height:16px;
      object-fit:cover;
      border-radius:2px;
    }

    .league-flag-text {
      display:inline-flex;
      align-items:center;
      justify-content:center;
      width:24px;
      height:17px;
      border-radius:3px;
      background:#d6ad62;
      color:#101f32;
      font-size:10px;
      font-weight:900;
      line-height:1;
    }

    .table-title-label { font-size:19px; }
    .table-title-label .league-flag {
      width:29px;
      height:20px;
      flex-basis:29px;
    }
    .table-title-label .league-flag-img,
    .table-title-label .league-flag-text {
      width:29px;
      height:20px;
    }

    .stats-league-label { font-size:10px; }
    .stats-league-label .league-flag {
      width:19px;
      height:13px;
      flex-basis:19px;
    }
    .stats-league-label .league-flag-img,
    .stats-league-label .league-flag-text {
      width:19px;
      height:13px;
    }

    .ticker-flag {
      display:inline-flex;
      align-items:center;
      justify-content:center;
      width:22px;
      height:15px;
      margin-right:6px;
      vertical-align:middle;
      overflow:hidden;
    }

    .ticker-flag .league-flag-img,
    .ticker-flag .league-flag-text {
      width:22px;
      height:15px;
    }

    .match-time .league-label {
      margin-bottom:3px;
      color:#a47b39;
      font-size:10px;
    }

    .club-profile {
      box-sizing:border-box; width:100%; max-width:100%; min-width:0;
      margin-bottom:18px; padding:18px;
      border:1px solid rgba(214,173,98,.24); border-radius:14px;
      background:linear-gradient(135deg,#101f32,#0a1422);
      color:#fff; overflow:hidden;
    }
    .club-profile *, .club-players * {
      box-sizing:border-box; min-width:0;
    }
    .club-profile-top {
      display:flex; align-items:center; gap:13px;
      padding-bottom:16px; border-bottom:1px solid rgba(255,255,255,.1);
    }
    .club-profile-badge {
      position:relative; width:54px; height:54px; flex:0 0 54px;
      display:grid; place-items:center; overflow:hidden;
      border:1px solid #d6ad62; border-radius:12px;
      background:rgba(255,255,255,.95); color:#e4bd76;
      font-size:19px; font-weight:800;
    }
    .club-profile-badge img {
      position:absolute; inset:3px; width:calc(100% - 6px);
      height:calc(100% - 6px); object-fit:contain; z-index:2;
    }
    .club-profile-heading { flex:1; min-width:0; }
    .club-profile-kicker {
      color:#d6ad62; font-size:9px; font-weight:800; letter-spacing:1px;
    }
    .club-profile-heading h3 {
      margin:5px 0; color:#fff; font-size:22px; line-height:1.25;
      white-space:normal; overflow-wrap:anywhere;
    }
    .club-profile-heading p {
      margin:5px 0 0; color:#aab6c5; font-size:12px; line-height:1.4;
    }
    .club-profile-league { margin-top:7px; }
    .club-profile-league .league-label {
      color:#e4bd76;
      font-size:11px;
    }

    .club-profile-facts {
      display:grid; grid-template-columns:repeat(2,minmax(0,1fr));
      gap:9px; padding:17px 0; width:100%;
    }
    .club-fact {
      min-width:0; padding:12px 11px;
      border:1px solid rgba(255,255,255,.08); border-radius:9px;
      background:rgba(255,255,255,.035); overflow:hidden;
    }
    .club-fact span, .club-profile-stadium span {
      display:block; color:#91a0b2; font-size:10px; font-weight:700;
      letter-spacing:.2px; line-height:1.5; white-space:normal;
      overflow-wrap:anywhere;
    }
    .club-fact strong {
      display:block; margin-top:6px; color:#e4bd76;
      font-size:19px; line-height:1.2;
    }
    .club-profile-stadium {
      padding:12px; border-radius:9px;
      background:rgba(255,255,255,.035);
    }
    .club-profile-stadium strong {
      display:block; margin-top:6px; color:#fff;
      font-size:13px; line-height:1.4; overflow-wrap:anywhere;
    }

    .club-squad-heading {
      display:flex; flex-wrap:wrap; align-items:center;
      justify-content:space-between; gap:8px;
      margin-top:20px; margin-bottom:12px;
    }
    .club-squad-heading h4 {
      margin:5px 0 0; color:#fff; font-size:18px; line-height:1.3;
    }
    .club-player-count { color:#aab6c5; font-size:11px; }

    .club-players {
      display:grid;
      grid-template-columns:minmax(0,1fr);
      gap:9px;
      width:100%;
      align-items:stretch;
    }
    .club-players .player-card {
      display:flex; align-items:center; gap:12px;
      width:100%; min-width:0; max-width:100%;
      padding:12px 14px; overflow:hidden;
      border:1px solid rgba(255,255,255,.12);
      border-radius:9px;
      background:#101f32 !important;
      color:#fff !important;
      text-align:left; font:inherit;
    }
    .club-players .player-card-clickable {
      cursor:pointer;
      transition:border-color .2s ease,background .2s ease,transform .2s ease;
    }
    .club-players .player-card-clickable:hover {
      border-color:rgba(214,173,98,.65);
      background:#172b42 !important;
      transform:translateY(-2px);
    }
    .club-players .player-number {
      flex:0 0 32px; width:32px; height:32px;
      display:grid; place-items:center; border-radius:8px;
      background:rgba(214,173,98,.12);
      color:#e4bd76 !important;
      font-size:12px; font-weight:800;
    }
    .club-players .player-info {
      flex:1; min-width:0; overflow:hidden;
    }
    .club-players .player-info strong {
      display:block !important;
      width:100%;
      color:#e4bd76 !important;
      -webkit-text-fill-color:#e4bd76 !important;
      opacity:1 !important;
      visibility:visible !important;
      font-size:14px;
      font-weight:700;
      line-height:1.4;
      white-space:normal;
      overflow-wrap:anywhere;
    }
    .club-players .player-info small {
      display:block !important;
      margin-top:4px;
      color:#c4cfdd !important;
      -webkit-text-fill-color:#c4cfdd !important;
      opacity:1 !important;
      visibility:visible !important;
      font-size:11px;
      line-height:1.4;
      white-space:normal;
      overflow-wrap:anywhere;
    }
    .player-card-arrow {
      flex:0 0 auto; color:#d6ad62; font-size:22px; line-height:1;
    }

    .player-modal {
      display:none; position:fixed; inset:0; z-index:9999;
      align-items:center; justify-content:center; padding:20px;
    }
    .player-modal.open { display:flex; }
    .player-modal-backdrop {
      position:absolute; inset:0; background:rgba(0,0,0,.78);
      backdrop-filter:blur(5px);
    }
    .player-modal-card {
      position:relative; z-index:1; width:100%; max-width:460px;
      max-height:90vh; overflow-y:auto; padding:28px;
      border:1px solid rgba(214,173,98,.35); border-radius:18px;
      background:linear-gradient(145deg,#14253a,#081321);
      color:#fff; box-shadow:0 20px 70px rgba(0,0,0,.5);
    }
    .player-modal-close {
      position:absolute; top:12px; right:14px; width:36px; height:36px;
      border:1px solid rgba(255,255,255,.12); border-radius:50%;
      background:rgba(255,255,255,.06); color:#fff;
      font-size:25px; line-height:1; cursor:pointer;
    }
    .player-profile { text-align:center; }
    .player-profile-avatar {
      display:grid; place-items:center; width:92px; height:92px;
      margin:8px auto 9px; border:2px solid #d6ad62;
      border-radius:50%; background:linear-gradient(145deg,#263d58,#101d2e);
      color:#e4bd76; font-size:28px; font-weight:800;
    }
    .player-profile-photo-note {
      display:block; margin:0 auto 15px; color:#8191a5;
      font-size:10px; line-height:1.4;
    }
    .player-profile-kicker {
      color:#d6ad62; font-size:10px; font-weight:800; letter-spacing:1.5px;
    }
    .player-profile h2 {
      margin:8px 0; color:#fff; font-size:25px; line-height:1.25;
      overflow-wrap:anywhere;
    }
    .player-profile-club { margin:0 0 12px; color:#aab6c5; font-size:14px; }
    .player-profile-league { display:flex; justify-content:center; margin-bottom:22px; }
    .player-profile-league .league-label { color:#e4bd76; }
    .player-profile-facts {
      display:grid; grid-template-columns:repeat(2,minmax(0,1fr));
      gap:10px; text-align:left;
    }
    .player-profile-fact {
      min-width:0; padding:15px; border:1px solid rgba(255,255,255,.09);
      border-radius:10px; background:rgba(255,255,255,.045);
    }
    .player-profile-fact span {
      display:block; margin-bottom:7px; color:#91a0b2;
      font-size:10px; font-weight:700; letter-spacing:.5px;
    }
    .player-profile-fact strong {
      display:block; color:#e4bd76; font-size:15px;
      line-height:1.35; overflow-wrap:anywhere;
    }
    body.player-modal-open { overflow:hidden; }

    .league-pill {
      display:inline-flex !important;
      align-items:center;
      gap:8px;
      white-space:nowrap;
    }

    .match-team-line {
      display:flex !important;
      align-items:center;
      justify-content:center;
      gap:8px;
      min-width:0;
    }
    .match-team-line > span:last-child { overflow-wrap:anywhere; }
    .match-team-badge {
      position:relative;
      display:inline-flex;
      flex:0 0 34px;
      width:34px;
      height:34px;
      align-items:center;
      justify-content:center;
      overflow:hidden;
      border-radius:50%;
      border:1px solid rgba(214,173,98,.38);
      background:rgba(255,255,255,.94);
      color:#14253a;
      font-size:10px;
      font-weight:800;
    }
    .match-team-badge img {
      position:absolute;
      inset:3px;
      z-index:2;
      width:calc(100% - 6px);
      height:calc(100% - 6px);
      object-fit:contain;
    }
    .match-team-badge .club-logo-fallback {
      display:grid;
      place-items:center;
      width:100%;
      height:100%;
    }

    @media (max-width:700px) {
      .club-profile { padding:14px; }
      .club-profile-facts { grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
    }
    @media (max-width:420px) {
      .club-profile-facts { grid-template-columns:1fr; }
      .club-profile-top { gap:10px; }
      .club-profile-badge { width:46px; height:46px; flex-basis:46px; }
      .club-profile-heading h3 { font-size:19px; }
      .player-modal-card { padding:22px 16px; }
      .player-profile h2 { font-size:21px; }
    }
  `;

  document.head.appendChild(style);
}

function setupControls() {
  $("#match-date").value = state.date;

  $("#match-date").addEventListener("change", event => {
    if (event.target.value) {
      state.date = event.target.value;
      loadMatches();
    }
  });

  $("#date-prev").addEventListener("click", () => changeDate(-1));
  $("#date-next").addEventListener("click", () => changeDate(1));

  $("#date-today").addEventListener("click", () => {
    state.date = new Date().toLocaleDateString("en-CA");
    $("#match-date").value = state.date;
    loadMatches();
  });

  $("#mobile-menu").addEventListener("click", () => {
    const nav = $("#main-nav");
    nav.classList.toggle("open");
    $("#mobile-menu").setAttribute(
      "aria-expanded",
      nav.classList.contains("open") ? "true" : "false"
    );
  });

  document.querySelectorAll(".main-nav a").forEach(link => {
    link.addEventListener("click", () => $("#main-nav").classList.remove("open"));
  });

  $("#club-league").addEventListener("change", () => loadClubs());
  $("#club-select").addEventListener("change", loadSquad);

  $("#table-body").addEventListener("click", event => {
    const team = event.target.closest("[data-team-name]");
    if (team) openTeamProfile(team.dataset.teamName);
  });

  $("#squad-grid").addEventListener("click", event => {
    const card = event.target.closest("[data-player-index]");
    if (!card) return;

    const player = state.selectedPlayers[Number(card.dataset.playerIndex)];
    if (player) openPlayerProfile(player);
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closePlayerProfile();
  });

  addClubStyles();
}

async function init() {
  $("#year").textContent = new Date().getFullYear();

  $("#today-label").textContent = new Intl.DateTimeFormat("pl-PL", {
    dateStyle: "full"
  }).format(new Date()).toUpperCase();

  setupControls();

  try {
    state.leagues = await api("/api/leagues");
    renderLeagueButtons();
    decorateTicker();

    $("#club-league").innerHTML = state.leagues.map(league =>
      `<option value="${esc(league.id)}">${esc(league.name)}</option>`
    ).join("");

    await Promise.all([
      loadMatches(),
      loadStandings(),
      loadNews(),
      loadHealth(),
      loadClubs(),
      loadClubLogos()
    ]);

  } catch (error) {
    showToast(error.message);

    $("#match-list").innerHTML =
      `<div class="empty-state">Nie udało się połączyć z serwerem LIGIVO.</div>`;
  }
}

init();
