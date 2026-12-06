import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart, Legend, RankBars, type Series } from "../components/Charts";
import { Icon } from "../components/Icon";
import { PosterCard } from "../components/PosterCard";
import { Segmented } from "../components/Segmented";
import { LiquidGlass } from "../glass/LiquidGlass";
import { backend } from "../lib/backend";
import { pool } from "../lib/importer";
import { computeStats, formatHours, type Scope } from "../lib/stats";
import { peopleFor } from "../lib/tmdb";
import type { StatsData } from "../lib/types";
import { useApp } from "../state/AppContext";
import { formatDate } from "../components/TitleSheet";

const SERIES: Series[] = [
  { name: "Movies", color: "var(--viz-1)" },
  { name: "Episodes", color: "var(--viz-2)" },
];

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat-tile glass">
      <span className="label">{label}</span>
      <strong>{value}</strong>
      {sub && <span className="muted-small">{sub}</span>}
    </div>
  );
}

export function Stats() {
  const { library, statsYear, setStatsYear, openTitle, settings, toast } = useApp();
  const [data, setData] = useState<StatsData | null>(null);
  const [scope, setScope] = useState<Scope>(statsYear ?? "all");
  const [table, setTable] = useState(false);
  const [peopleProgress, setPeopleProgress] = useState<{ done: number; total: number } | null>(null);
  const cancelled = useRef(false);

  const load = () => backend.statsData().then(setData).catch((e) => toast(String(e), "error"));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library]);
  useEffect(() => () => void (cancelled.current = true), []);
  useEffect(() => {
    if (statsYear) setScope(statsYear);
    return () => setStatsYear(null);
  }, [statsYear, setStatsYear]);

  const stats = useMemo(() => (data ? computeStats(data, scope) : null), [data, scope]);
  if (!stats) return null;

  const thisYear = new Date().getFullYear();
  const years = [...new Set([thisYear, ...stats.years])].sort((a, b) => b - a).slice(0, 4);
  const hours = (m: number) => formatHours(m);
  const r = stats.review;

  const loadPeople = async () => {
    const missing = stats.people.missing;
    setPeopleProgress({ done: 0, total: missing.length });
    let failed = 0;
    await pool(
      missing,
      4,
      async (t) => {
        try {
          await backend.peopleSync(t.id, await peopleFor(settings.tmdbKey, t, settings.language));
        } catch {
          failed++;
        }
        setPeopleProgress((p) => p && { ...p, done: p.done + 1 });
      },
      () => cancelled.current,
    );
    setPeopleProgress(null);
    if (failed) toast(`Cast & crew couldn't be loaded for ${failed} titles. Try again later.`, "error");
    load();
  };

  return (
    <div className="screen-inner stats">
      <header className="page-head">
        <div>
          <h1>{scope === "all" ? "Stats" : `${scope} in review`}</h1>
          <p>{scope === "all" ? "Everything you've watched, all time." : `What you watched in ${scope}, from your diary and ticked episodes.`}</p>
        </div>
        <div className="page-actions">
          <Segmented
            label="Period"
            value={scope}
            onChange={setScope}
            options={[{ value: "all" as Scope, label: "All time" }, ...years.map((y) => ({ value: y as Scope, label: String(y) }))]}
          />
        </div>
      </header>

      {r && (
        <LiquidGlass className="review-hero" radius={30} bezel={22} strength={46} tint="accent">
          <div className="review-grid">
            <div className="review-big">
              <span className="label">Your {scope}</span>
              <strong>{hours(stats.minutes)}</strong>
              <span>
                {stats.movieViews} films · {stats.episodes} episodes · {r.daysActive} days with something on screen
              </span>
            </div>
            <ul className="review-facts">
              {r.longestStreak && r.longestStreak.days > 1 && (
                <li>
                  <span className="label">Longest streak</span>
                  <b>{r.longestStreak.days} days in a row</b>
                  <em>
                    {formatDate(r.longestStreak.from, { day: "numeric", month: "short" })} – {formatDate(r.longestStreak.to, { day: "numeric", month: "short" })}
                  </em>
                </li>
              )}
              {r.busiestMonth && (
                <li>
                  <span className="label">Busiest month</span>
                  <b>{r.busiestMonth.label}</b>
                  <em>{hours(r.busiestMonth.movieMinutes + r.busiestMonth.episodeMinutes)}</em>
                </li>
              )}
              {stats.genres[0] && (
                <li>
                  <span className="label">Top genre</span>
                  <b>{stats.genres[0].name}</b>
                  <em>{stats.genres[0].count} titles</em>
                </li>
              )}
              {r.busiestDay && (
                <li>
                  <span className="label">Biggest day</span>
                  <b>{formatDate(r.busiestDay.day, { day: "numeric", month: "long" })}</b>
                  <em>{hours(r.busiestDay.minutes)}</em>
                </li>
              )}
              {r.first && (
                <li>
                  <span className="label">First of the year</span>
                  <b>{r.first.title.title}</b>
                  <em>{formatDate(r.first.day, { day: "numeric", month: "short" })}</em>
                </li>
              )}
              <li>
                <span className="label">New to you</span>
                <b>{r.newTitles} titles</b>
                <em>watched for the first time</em>
              </li>
            </ul>
          </div>
        </LiquidGlass>
      )}

      <div className="stat-tiles">
        <Tile label="Time watched" value={hours(stats.minutes)} sub={`≈ ${Math.round(stats.minutes / 60 / 24)} days`} />
        <Tile label="Films" value={String(stats.movies)} sub={stats.movieViews > stats.movies ? `${stats.movieViews} viewings` : undefined} />
        <Tile label="Episodes" value={stats.episodes.toLocaleString()} sub={`${stats.series} series`} />
        <Tile label="Average rating" value={stats.avgRating ? `★ ${stats.avgRating.toFixed(2)}` : "–"} sub={`${stats.rated} rated`} />
      </div>

      {scope !== "all" && stats.undatedExcluded > 0 && (
        <p className="muted-small note">
          {stats.undatedExcluded} imported titles have no watch date, so they only count in All time.
        </p>
      )}

      <div className="stats-grid">
        <section className="card glass wide">
          <div className="section-head">
            <h2>{scope === "all" ? "Last 12 months" : `Month by month`}</h2>
            <div className="head-tools">
              <Legend series={SERIES} />
              <button className="link" onClick={() => setTable((t) => !t)}>
                {table ? "Show chart" : "Show table"}
              </button>
            </div>
          </div>
          {table ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Films</th>
                  <th>Episodes</th>
                  <th>Hours</th>
                </tr>
              </thead>
              <tbody>
                {stats.months.map((m) => (
                  <tr key={m.key}>
                    <td>
                      {m.label} {m.key.slice(0, 4)}
                    </td>
                    <td>{m.movies}</td>
                    <td>{m.episodes}</td>
                    <td>{((m.movieMinutes + m.episodeMinutes) / 60).toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <BarChart
              ariaLabel="Hours watched per month, films and episodes"
              series={SERIES}
              format={(v) => `${Math.round(v)} h`}
              columns={stats.months.map((m) => ({
                label: m.label,
                values: [m.movieMinutes / 60, m.episodeMinutes / 60],
                tooltip: (
                  <>
                    <b>
                      {m.label} {m.key.slice(0, 4)}
                    </b>
                    <span>
                      <i style={{ background: "var(--viz-1)" }} /> {m.movies} films · {hours(m.movieMinutes)}
                    </span>
                    <span>
                      <i style={{ background: "var(--viz-2)" }} /> {m.episodes} episodes · {hours(m.episodeMinutes)}
                    </span>
                  </>
                ),
              }))}
            />
          )}
        </section>

        <section className="card glass">
          <div className="section-head">
            <h2>Your ratings</h2>
            <span className="muted-small">{stats.rated} rated</span>
          </div>
          <BarChart
            ariaLabel="Number of titles per star rating"
            series={[{ name: "Titles", color: "var(--viz-1)" }]}
            height={200}
            columns={stats.ratings.map((x) => ({
              label: x.value % 1 ? "" : `${x.value}★`,
              values: [x.count],
              tooltip: (
                <>
                  <b>★ {x.value.toFixed(1)}</b>
                  <span>{x.count} titles</span>
                </>
              ),
            }))}
          />
        </section>

        <section className="card glass">
          <div className="section-head">
            <h2>Top genres</h2>
          </div>
          {stats.genres.length ? <RankBars rows={stats.genres} unit="titles" /> : <p className="muted-small">No genres yet.</p>}
        </section>

        <section className="card glass">
          <div className="section-head">
            <h2>By release decade</h2>
          </div>
          <BarChart
            ariaLabel="Titles watched by release decade"
            series={[{ name: "Titles", color: "var(--viz-1)" }]}
            height={200}
            columns={stats.decades.map((d) => ({
              label: d.label,
              values: [d.count],
              tooltip: (
                <>
                  <b>{d.label}</b>
                  <span>{d.count} titles</span>
                </>
              ),
            }))}
          />
        </section>

        <section className="card glass">
          <div className="section-head">
            <h2>Most watched series</h2>
          </div>
          {stats.topSeries.length === 0 ? (
            <p className="muted-small">Tick episodes to see your series here.</p>
          ) : (
            <ol className="top-series">
              {stats.topSeries.map((s, i) => (
                <li key={s.title.id}>
                  <button onClick={() => openTitle(s.title)}>
                    <span className="rank">{i + 1}</span>
                    <span className="grow">{s.title.title}</span>
                    <span className="muted-small">
                      {s.episodes} ep · {hours(s.minutes)}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="card glass wide">
          <div className="section-head">
            <h2>Cast & crew you watch most</h2>
            <span className="muted-small">
              from {stats.people.synced} of {stats.people.total} titles
            </span>
          </div>
          {stats.people.missing.length > 0 && (
            <div className="people-load">
              {peopleProgress ? (
                <>
                  <span className="import-progress">
                    <span style={{ width: `${(peopleProgress.done / Math.max(1, peopleProgress.total)) * 100}%` }} />
                  </span>
                  <span className="muted-small">
                    Loading cast & crew… {peopleProgress.done} / {peopleProgress.total}
                  </span>
                </>
              ) : (
                <>
                  <span className="muted-small">
                    {stats.people.missing.length} titles haven't had their cast & crew loaded yet (titles you open load it automatically).
                  </span>
                  <button className="btn glass" onClick={loadPeople} disabled={!settings.tmdbKey && !location.search.includes("demo")}>
                    <Icon name="refresh" size={15} /> Load from TMDB
                  </button>
                </>
              )}
            </div>
          )}
          <div className="people-cols">
            <div>
              <span className="label">Actors</span>
              {stats.cast.length ? (
                <RankBars rows={stats.cast.map((c) => ({ ...c, hint: c.titles.slice(0, 6).join(", ") }))} unit="titles" color="var(--viz-2)" />
              ) : (
                <p className="muted-small">Nothing yet.</p>
              )}
            </div>
            <div>
              <span className="label">Directors & creators</span>
              {stats.makers.length ? (
                <RankBars rows={stats.makers.map((c) => ({ ...c, hint: c.titles.slice(0, 6).join(", ") }))} unit="titles" />
              ) : (
                <p className="muted-small">Nothing yet.</p>
              )}
            </div>
          </div>
        </section>

        {stats.favourites.length > 0 && (
          <section className="card glass wide">
            <div className="section-head">
              <h2>Your highest rated{scope === "all" ? "" : ` of ${scope}`}</h2>
            </div>
            <div className="similar-row">
              {stats.favourites.map((t) => (
                <PosterCard
                  key={t.id}
                  title={t.title}
                  year={t.year}
                  mediaType={t.mediaType}
                  posterPath={t.posterPath}
                  subtitle={`★ ${t.rating!.toFixed(1)}`}
                  onClick={() => openTitle(t)}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
