import { Icon, type IconName } from "../components/Icon";

const content: Record<"library" | "stats", { icon: IconName; title: string; text: string; items: string[] }> = {
  library: {
    icon: "library",
    title: "Your library arrives in phase 2",
    text: "Everything you've watched, with ratings, notes and episode progress.",
    items: [
      "Mark movies watched, with date and half-star rating",
      "Season and episode check-offs with an Up Next episode per series",
      "Status: watching, completed, on hold, dropped",
      "Diary of every viewing, rewatches included",
    ],
  },
  stats: {
    icon: "stats",
    title: "Stats arrive in phase 4",
    text: "A picture of your watching habits, built from your library and diary.",
    items: [
      "Hours watched by month and year",
      "Top genres, actors and directors",
      "Ratings spread",
      "A Year in Review every December",
    ],
  },
};

export function ComingSoon({ which }: { which: "library" | "stats" }) {
  const c = content[which];
  return (
    <div className="screen-inner">
      <div className="empty glass coming">
        <Icon name={c.icon} size={38} />
        <h2>{c.title}</h2>
        <p>{c.text}</p>
        <ul>
          {c.items.map((i) => (
            <li key={i}>
              <Icon name="check" size={15} /> {i}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
