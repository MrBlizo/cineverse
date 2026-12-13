import { LiquidGlass } from "../glass/LiquidGlass";
import { openExternal } from "../lib/open";
import { describeProgress, RELEASES_URL } from "../lib/updates";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";

/** Floating card that announces a new version and installs it. */
export function UpdateCard() {
  const { update, updateStatus, installUpdateNow, dismissUpdate, screen } = useApp();
  // On Home the update shows as a banner at the top instead (UpdateBanner).
  if (!update || screen === "home" || (updateStatus.dismissed && !updateStatus.progress)) return null;
  const { progress } = updateStatus;
  const pct =
    progress?.phase === "download" && progress.total ? Math.min(100, (progress.done / progress.total) * 100) : null;

  return (
    <LiquidGlass className="update-card" radius={22} bezel={14} strength={36} tint="strong" role="status">
      <div className="update-icon">
        <Icon name="download" size={20} />
      </div>
      <div className="update-text">
        <b>Cineverse {update.version} is available</b>
        {progress ? (
          <>
            <span>{describeProgress(progress)}</span>
            <div className="update-bar" aria-hidden>
              <i
                style={{ width: pct === null ? (progress.phase === "install" ? "100%" : "35%") : `${pct}%` }}
                className={pct === null && progress.phase === "download" ? "indeterminate" : ""}
              />
            </div>
          </>
        ) : (
          <span>
            Your library is kept.{" "}
            <button className="link" onClick={() => openExternal(`${RELEASES_URL}/tag/v${update.version}`)}>
              What's new
            </button>
          </span>
        )}
      </div>
      {!progress && (
        <div className="update-actions">
          <button className="btn glass" onClick={dismissUpdate}>
            Later
          </button>
          <button className="btn accent" onClick={installUpdateNow}>
            Install &amp; restart
          </button>
        </div>
      )}
    </LiquidGlass>
  );
}

/** Banner at the top of Home when a new version is available. */
export function UpdateBanner() {
  const { update, updateStatus, installUpdateNow, dismissUpdate } = useApp();
  if (!update || (updateStatus.dismissed && !updateStatus.progress)) return null;
  const { progress } = updateStatus;
  const pct =
    progress?.phase === "download" && progress.total ? Math.min(100, (progress.done / progress.total) * 100) : null;
  return (
    <div className="import-banner glass update-banner" role="status">
      <Icon name="download" size={22} />
      <div>
        <strong>Cineverse {update.version} is available</strong>
        {progress ? (
          <>
            <span className="muted-small">{describeProgress(progress)}</span>
            <div className="update-bar" aria-hidden>
              <i
                style={{ width: pct === null ? (progress.phase === "install" ? "100%" : "35%") : `${pct}%` }}
                className={pct === null && progress.phase === "download" ? "indeterminate" : ""}
              />
            </div>
          </>
        ) : (
          <span className="muted-small">
            Install it in one click. Your library and settings are kept.{" "}
            <button className="link" onClick={() => openExternal(`${RELEASES_URL}/tag/v${update.version}`)}>
              What's new
            </button>
          </span>
        )}
      </div>
      {!progress && (
        <>
          <button className="btn glass" onClick={dismissUpdate}>
            Later
          </button>
          <button className="btn accent" onClick={installUpdateNow}>
            Install &amp; restart
          </button>
        </>
      )}
    </div>
  );
}
