import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

// ---- Game constants (same as the Flask version) ----
const MAX_ROUNDS = 4;
const MIN_TEAMS = 2;
const MAX_TEAMS = 4;
const FINISHED_FIRST_BONUS = 500;
const THREES_HEARTS_POINTS = 100;
const CLEAN_BOOK_POINTS = 500;
const DIRTY_BOOK_POINTS = 300;

const app = document.getElementById("app");
const headerBar = document.getElementById("header-bar");

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function formatDatetime(value) {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d)) return String(value);
  const date = d.toLocaleDateString("en-US", { month: "long", day: "2-digit", year: "numeric" });
  const time = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  return `${date} at ${time}`;
}

function showError(err) {
  console.error(err);
  app.innerHTML = `<div class="error-msg">Something went wrong: ${esc(err.message || err)}</div>
    <a href="#/" class="btn-secondary">Back to start</a>`;
}

// ---- Setup check ----
if (SUPABASE_URL.includes("YOUR-PROJECT") || SUPABASE_ANON_KEY.includes("YOUR-ANON")) {
  app.innerHTML = `<div class="error-msg">Open <code>config.js</code> and paste in your Supabase URL and anon key.</div>`;
  throw new Error("Supabase config missing");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---- Router ----
async function route() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  renderHeader(session);
  if (!session) return renderLogin();

  const [view, arg] = location.hash.replace(/^#\/?/, "").split("/");
  try {
    if (view === "game" && arg) await renderGame(Number(arg));
    else if (view === "history") await renderHistory();
    else await renderSetup();
  } catch (e) {
    showError(e);
  }
}

window.addEventListener("hashchange", route);
// Only react to sign-out here. Reacting to SIGNED_IN would re-render (and wipe a half-filled
// form) every time the tab regains focus.
supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") route();
});

function renderHeader(session) {
  if (!session) {
    headerBar.innerHTML = "";
    return;
  }
  headerBar.innerHTML = `<button class="link-btn" id="signout">Sign out</button>`;
  document.getElementById("signout").onclick = async () => {
    await supabase.auth.signOut();
  };
}

// ---- Login ----
function renderLogin() {
  app.innerHTML = `
    <div class="auth-container">
      <h2>Sign in</h2>
      <form id="login-form">
        <div class="team-input">
          <label for="email">Email:</label>
          <input type="email" id="email" autocomplete="username" required>
        </div>
        <div class="team-input">
          <label for="password">Password:</label>
          <input type="password" id="password" autocomplete="current-password" required>
        </div>
        <div id="login-error"></div>
        <button type="submit" class="btn-primary">Sign in</button>
      </form>
    </div>`;
  document.getElementById("login-form").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    const { error } = await supabase.auth.signInWithPassword({
      email: document.getElementById("email").value.trim(),
      password: document.getElementById("password").value,
    });
    if (error) {
      document.getElementById("login-error").innerHTML = `<div class="error-msg">${esc(error.message)}</div>`;
      btn.disabled = false;
      return;
    }
    route();
  };
}

// ---- Setup (home) ----
async function renderSetup() {
  const { data: active } = await supabase
    .from("games")
    .select("id")
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1);
  const resume = active && active[0]
    ? `<p class="instructions"><a href="#/game/${active[0].id}" class="btn-secondary">Resume game in progress</a></p>`
    : "";

  const inputs = [1, 2, 3, 4]
    .map(
      (i) => `
      <div class="team-input">
        <label for="team${i}">Team ${i}${i > 2 ? " (optional)" : ""}:</label>
        <input type="text" id="team${i}" maxlength="40" ${i <= 2 ? "required" : ""}>
      </div>`
    )
    .join("");

  app.innerHTML = `
    <div class="setup-container">
      <h2>Setup Game</h2>
      ${resume}
      <p class="instructions">Enter team names (${MIN_TEAMS}-${MAX_TEAMS} teams required)</p>
      <form id="setup-form">
        <div class="team-inputs">${inputs}</div>
        <div id="setup-error"></div>
        <button type="submit" class="btn-primary">Start Game</button>
        <a href="#/history" class="btn-secondary">View History</a>
      </form>
      <div class="rules-summary">
        <h3>Scoring Rules</h3>
        <div class="rules-section">
          <h4>Points</h4>
          <ul>
            <li>First to discard all cards: +${FINISHED_FIRST_BONUS}</li>
            <li>Each 3 of hearts: +${THREES_HEARTS_POINTS}</li>
            <li>Clean books: +${CLEAN_BOOK_POINTS} each</li>
            <li>Dirty books: +${DIRTY_BOOK_POINTS} each</li>
            <li>Plus all discarded card points</li>
          </ul>
        </div>
      </div>
    </div>`;

  document.getElementById("setup-form").onsubmit = async (e) => {
    e.preventDefault();
    const names = [1, 2, 3, 4].map((i) => document.getElementById(`team${i}`).value.trim()).filter(Boolean);
    const errBox = document.getElementById("setup-error");
    if (names.length < MIN_TEAMS) {
      errBox.innerHTML = `<div class="error-msg">Enter at least ${MIN_TEAMS} team names.</div>`;
      return;
    }
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) {
      errBox.innerHTML = `<div class="error-msg">Team names must be different.</div>`;
      return;
    }
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      const { data: game, error } = await supabase.from("games").insert({ status: "active" }).select("id").single();
      if (error) throw error;
      const { error: teamErr } = await supabase
        .from("teams")
        .insert(names.map((name, idx) => ({ game_id: game.id, name, position: idx + 1 })));
      if (teamErr) {
        await supabase.from("games").delete().eq("id", game.id);
        throw teamErr;
      }
      location.hash = `#/game/${game.id}`;
    } catch (err) {
      errBox.innerHTML = `<div class="error-msg">${esc(err.message || err)}</div>`;
      btn.disabled = false;
    }
  };
}

// ---- Game ----
function summarize(game) {
  const teams = [...game.teams].sort((a, b) => a.position - b.position).map((t) => {
    const byRound = {};
    for (const r of t.round_scores) byRound[r.round_number] = r.total_score;
    const scores = Array.from({ length: MAX_ROUNDS }, (_, i) => byRound[i + 1] ?? 0);
    return { id: t.id, name: t.name, scores, total: scores.reduce((a, b) => a + b, 0) };
  });
  const completedRounds = Math.max(0, ...game.teams.flatMap((t) => t.round_scores.map((r) => r.round_number)));
  return { teams, currentRound: completedRounds + 1 };
}

async function renderGame(gameId) {
  const { data: game, error } = await supabase
    .from("games")
    .select("id,status,teams(id,name,position,round_scores(round_number,total_score))")
    .eq("id", gameId)
    .maybeSingle();
  if (error) throw error;
  if (!game) {
    location.hash = "#/";
    return;
  }

  const { teams, currentRound } = summarize(game);
  const gameComplete = currentRound > MAX_ROUNDS;

  if (gameComplete) {
    if (game.status !== "completed") {
      await supabase.from("games").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", gameId);
    }
    const winner = teams.reduce((best, t) => (t.total > best.total ? t : best), teams[0]);
    const rows = teams
      .map(
        (t) => `
        <tr ${t === winner ? 'class="winner-row"' : ""}>
          <td class="team-name">${esc(t.name)}</td>
          ${t.scores.map((s) => `<td>${s}</td>`).join("")}
          <td class="total-column"><strong>${t.total}</strong></td>
        </tr>`
      )
      .join("");
    app.innerHTML = `
      <div class="game-container">
        <div class="game-complete">
          <h2>Game Complete!</h2>
          <div class="winner-announcement">
            <h3>Winner: ${esc(winner.name)}</h3>
            <p class="winner-score">Final Score: ${winner.total} points</p>
          </div>
          <div class="final-scores">
            <h3>Final Standings</h3>
            <table class="scores-table">
              <thead><tr><th>Team</th>${Array.from({ length: MAX_ROUNDS }, (_, i) => `<th>Round ${i + 1}</th>`).join("")}<th class="total-column">Total</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
          <a href="#/" class="btn-primary">Start New Game</a>
          <a href="#/history" class="btn-secondary">View History</a>
        </div>
      </div>`;
    return;
  }

  const head = Array.from({ length: currentRound - 1 }, (_, i) => `<th>R${i + 1}</th>`).join("");
  const standings = teams
    .map(
      (t) => `
      <tr>
        <td class="team-name">${esc(t.name)}</td>
        ${t.scores.slice(0, currentRound - 1).map((s) => `<td>${s}</td>`).join("")}
        <td class="total-column"><strong>${t.total}</strong></td>
      </tr>`
    )
    .join("");

  const teamForms = teams
    .map(
      (t) => `
      <div class="team-scoring">
        <h4>${esc(t.name)}</h4>
        <div class="scoring-section">
          <div class="form-group">
            <label><input type="checkbox" id="t${t.id}_finished"> Finished first (+${FINISHED_FIRST_BONUS})</label>
          </div>
          <div class="form-group">
            <label for="t${t.id}_hearts">3 of Hearts:</label>
            <input type="number" inputmode="numeric" id="t${t.id}_hearts" min="0">
            <span class="hint">(x${THREES_HEARTS_POINTS} each)</span>
          </div>
          <div class="form-group">
            <label for="t${t.id}_clean">Clean Books:</label>
            <input type="number" inputmode="numeric" id="t${t.id}_clean" min="0">
            <span class="hint">(x${CLEAN_BOOK_POINTS} each)</span>
          </div>
          <div class="form-group">
            <label for="t${t.id}_dirty">Dirty Books:</label>
            <input type="number" inputmode="numeric" id="t${t.id}_dirty" min="0">
            <span class="hint">(x${DIRTY_BOOK_POINTS} each)</span>
          </div>
          <div class="form-group">
            <label for="t${t.id}_discarded">Discarded Card Points:</label>
            <input type="number" id="t${t.id}_discarded">
          </div>
        </div>
      </div>`
    )
    .join("");

  app.innerHTML = `
    <div class="game-container">
      <div class="round-header"><h2>Round ${currentRound} of ${MAX_ROUNDS}</h2></div>
      <div class="current-standings">
        <h3>Current Standings</h3>
        <table class="standings-table">
          <thead><tr><th>Team</th>${head}<th class="total-column">Total</th></tr></thead>
          <tbody>${standings}</tbody>
        </table>
      </div>
      <form id="round-form" class="scoring-form">
        <h3>Enter Scores for Round ${currentRound}</h3>
        ${teamForms}
        <div id="round-error"></div>
        <div class="form-actions">
          <button type="submit" class="btn-primary">Submit Round ${currentRound}</button>
          <a href="#/" class="btn-secondary">Leave Game</a>
          <a href="#/history" class="btn-secondary">View History</a>
        </div>
      </form>
    </div>`;

  document.getElementById("round-form").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    const num = (id) => Math.max(0, parseInt(document.getElementById(id).value, 10) || 0);
    const signedNum = (id) => parseInt(document.getElementById(id).value, 10) || 0;

    const rows = teams.map((t) => {
      const finished = document.getElementById(`t${t.id}_finished`).checked;
      const hearts = num(`t${t.id}_hearts`);
      const clean = num(`t${t.id}_clean`);
      const dirty = num(`t${t.id}_dirty`);
      const discarded = signedNum(`t${t.id}_discarded`);
      const total =
        (finished ? FINISHED_FIRST_BONUS : 0) +
        hearts * THREES_HEARTS_POINTS +
        clean * CLEAN_BOOK_POINTS +
        dirty * DIRTY_BOOK_POINTS +
        discarded;
      return {
        game_id: gameId,
        team_id: t.id,
        round_number: currentRound,
        finished_first: finished,
        threes_hearts: hearts,
        clean_books: clean,
        dirty_books: dirty,
        discarded_points: discarded,
        total_score: total,
      };
    });

    try {
      const { error: insErr } = await supabase.from("round_scores").insert(rows);
      if (insErr) throw insErr;
      if (currentRound === MAX_ROUNDS) {
        const { error: upErr } = await supabase
          .from("games")
          .update({ status: "completed", completed_at: new Date().toISOString() })
          .eq("id", gameId);
        if (upErr) throw upErr;
      }
      await renderGame(gameId);
    } catch (err) {
      document.getElementById("round-error").innerHTML = `<div class="error-msg">${esc(err.message || err)}</div>`;
      btn.disabled = false;
    }
  };
}

// ---- History ----
async function renderHistory() {
  const { data: games, error } = await supabase
    .from("games")
    .select("id,created_at,completed_at,status,teams(id,name,position,round_scores(*))")
    .order("created_at", { ascending: false });
  if (error) throw error;

  const header = `
    <div class="history-header">
      <h2>Game History</h2>
      <div class="history-actions"><a href="#/" class="btn-secondary">New Game</a></div>
    </div>`;

  if (!games.length) {
    app.innerHTML = `
      <div class="history-container">${header}
        <div class="empty-state">
          <h3>No Games Yet</h3>
          <p>Start playing to see your game history here!</p>
          <a href="#/" class="btn-primary">Start Your First Game</a>
        </div>
      </div>`;
    return;
  }

  const cards = games
    .map((game) => {
      const teams = [...game.teams]
        .sort((a, b) => a.position - b.position)
        .map((t) => {
          const rounds = [...t.round_scores].sort((a, b) => a.round_number - b.round_number);
          return { ...t, rounds, total: rounds.reduce((s, r) => s + r.total_score, 0) };
        });
      const ranked = [...teams].sort((a, b) => b.total - a.total);

      const standingsRows = ranked
        .map((t, idx) => {
          const isWinner = idx === 0 && game.status === "completed";
          const cells = [1, 2, 3, 4]
            .map((n) => {
              const r = t.rounds.find((x) => x.round_number === n);
              return `<td>${r ? r.total_score : "-"}</td>`;
            })
            .join("");
          return `
            <tr ${isWinner ? 'class="winner-row"' : ""}>
              <td class="team-name">${esc(t.name)}${isWinner ? ' <span class="winner-badge">Winner</span>' : ""}</td>
              ${cells}
              <td class="total-column"><strong>${t.total}</strong></td>
            </tr>`;
        })
        .join("");

      const details = teams
        .map(
          (t) => `
          <div class="team-details">
            <h5>${esc(t.name)}</h5>
            <table class="details-table">
              <thead><tr><th>Round</th><th>Finished First</th><th>3♥</th><th>Clean Books</th><th>Dirty Books</th><th>Discarded Pts</th><th>Total</th></tr></thead>
              <tbody>
                ${t.rounds
                  .map(
                    (r) => `
                  <tr>
                    <td><strong>${r.round_number}</strong></td>
                    <td>${r.finished_first ? "✓" : "-"}</td>
                    <td>${r.threes_hearts}</td>
                    <td>${r.clean_books}</td>
                    <td>${r.dirty_books}</td>
                    <td>${r.discarded_points}</td>
                    <td><strong>${r.total_score}</strong></td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>`
        )
        .join("");

      return `
        <div class="game-card">
          <div class="game-header">
            <h3>Game #${game.id}</h3>
            <div class="game-meta">
              <div class="game-dates">
                <span class="game-date"><strong>Started:</strong> ${esc(formatDatetime(game.created_at))}</span>
                ${game.completed_at ? `<span class="game-date"><strong>Completed:</strong> ${esc(formatDatetime(game.completed_at))}</span>` : ""}
              </div>
              <span class="game-status status-${esc(game.status)}">${esc(game.status)}</span>
            </div>
          </div>
          <div class="game-summary">
            <h4>Final Standings</h4>
            <table class="standings-table">
              <thead><tr><th>Team</th><th>Round 1</th><th>Round 2</th><th>Round 3</th><th>Round 4</th><th>Total</th></tr></thead>
              <tbody>${standingsRows}</tbody>
            </table>
          </div>
          <div class="game-actions">
            ${game.status === "active" ? `<a href="#/game/${game.id}" class="btn-secondary">Resume</a>` : ""}
            <button class="btn-danger" data-delete="${game.id}">Delete game</button>
          </div>
          <details class="game-details">
            <summary>View Detailed Scoring</summary>
            <div class="detailed-scoring">${details}</div>
          </details>
        </div>`;
    })
    .join("");

  app.innerHTML = `<div class="history-container">${header}${cards}</div>`;

  app.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Delete this game and all its scores? This can't be undone.")) return;
      btn.disabled = true;
      const { error: delErr } = await supabase.from("games").delete().eq("id", Number(btn.dataset.delete));
      if (delErr) {
        alert(delErr.message);
        btn.disabled = false;
        return;
      }
      renderHistory().catch(showError);
    };
  });
}

route();
