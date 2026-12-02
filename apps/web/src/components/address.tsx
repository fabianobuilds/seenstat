import { Fragment } from "react";
import { addressPieces } from "@/lib/address";

/**
 * A web address that may break only after a dot, a hyphen or a slash ("brunnhalder-" / "schreinerei.ch"), never inside a name.
 * Needs a parent without overflow-wrap: anywhere (class "addr" sets break-word, which keeps the width of the longest piece).
 */
export function Address({ text, className }: { text: string; className?: string }) {
  const pieces = addressPieces(text);
  return (
    <span className={className ? `addr ${className}` : "addr"}>
      {pieces.map((piece, i) => (
        <Fragment key={i}>
          {piece}
          {i < pieces.length - 1 && <wbr />}
        </Fragment>
      ))}
    </span>
  );
}
