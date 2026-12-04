import { ArrowUpRight } from "lucide-react";
import { CINEMA_TIMELINE } from "./cinema-timeline.js";

export default function CinemaTimeline({ copy }) {
  return (
    <>
      <ol className="cinema-timeline" role="list">
        {CINEMA_TIMELINE.map(({ year, image, title, body, sources }) => {
          const date = typeof year === "string" ? year : copy(year);
          const imagePath = `/brand/cinema-history/${image}`;
          return (
            <li key={image} className="cinema-timeline__entry">
              <div className="cinema-timeline__meta">
                <span className="cinema-timeline__date">{date}</span>
                <img
                  className="cinema-timeline__thumbnail"
                  src={`${imagePath}.webp`}
                  srcSet={`${imagePath}.webp 320w, ${imagePath}-528.webp 528w`}
                  sizes="auto, (max-width: 700px) min(420px, calc(100vw - 82px)), 112px"
                  alt=""
                  width="320"
                  height="180"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div className="cinema-timeline__event">
                <h2 className="cinema-timeline__title">{copy(title)}</h2>
                {copy(body)
                  .split("\n\n")
                  .map((paragraph) => (
                    <p key={paragraph} className="cinema-timeline__description">
                      {paragraph}
                    </p>
                  ))}
                <ul className="cinema-timeline__sources" role="list">
                  {sources.map(([ru, en, url]) => (
                    <li key={url}>
                      <a className="cinema-timeline__source" href={url}>
                        {copy([ru, en])}
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="cinema-timeline__note">
        {copy([
          "Часть иллюстраций — художественные реконструкции.",
          "Some illustrations are artistic reconstructions.",
        ])}
      </p>
    </>
  );
}
