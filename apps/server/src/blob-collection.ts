import type { BlobStore } from "./blobs";
import type { Queryable } from "./db/database";
import { media, signatureRequests, versions } from "./db/schema";

/**
 * How long a blob nobody refers to stays: a save stores the bytes before it writes their row
 * (files/routes.ts), and storing them again renews the time (blobs.ts), so a blob of a save under
 * way is never taken: not by the age, and not by a removal that began before the renewal (collectBlobs). Gezählt ab dem letzten Speichern, nicht ab dem Ausdünnen: Der Blob einer
 * alten Version geht mit der nächsten Sammlung, deshalb prüft das Backup seine Blobs (backup.ts).
 */
export const BLOB_GRACE_MS = 60 * 60 * 1000;

/** The blobs to remove: older than the grace and named by no version, no image and no signature request. */
export const unusedBlobs = (
  blobs: readonly { sha256: string; storedAt: Date }[],
  used: ReadonlySet<string>,
  now: Date,
): string[] =>
  blobs
    .filter(({ sha256, storedAt }) => !used.has(sha256) && now.getTime() - storedAt.getTime() > BLOB_GRACE_MS)
    .map(({ sha256 }) => sha256);

/** Die Blobs, auf die die Datenbank zeigt: Versionen, Bilder und Vorgänge zum Unterschreiben. */
export const usedBlobs = (db: Queryable): Set<string> =>
  new Set(
    [
      ...db.selectDistinct({ sha256: versions.sha256 }).from(versions).all(),
      ...db.selectDistinct({ sha256: media.sha256 }).from(media).all(),
      // Ein Vorgang hält die eingefrorene Version und seinen Stand (signing/requests.ts).
      ...db.selectDistinct({ sha256: signatureRequests.baseSha256 }).from(signatureRequests).all(),
      ...db.selectDistinct({ sha256: signatureRequests.currentSha256 }).from(signatureRequests).all(),
    ].map((row) => row.sha256),
  );

/** Removes the blobs that thinning (files/thinning.ts) left without a version; returns how many it removed. */
export const collectBlobs = async (db: Queryable, blobs: BlobStore, now: Date): Promise<number> => {
  const listed = await blobs.list();
  // Read after the listing: a row written meanwhile is then seen. A blob stored meanwhile is not young
  // here (the listing holds its old time), so `remove` takes the listed time along and keeps the blob
  // when it was stored again since (blobs.ts).
  const unused = new Set(unusedBlobs(listed, usedBlobs(db), now));
  return listed
    .filter(({ sha256 }) => unused.has(sha256))
    .reduce(async (count, { sha256, storedAt }) => {
      const removedSoFar = await count;
      return (await blobs.remove(sha256, storedAt)) ? removedSoFar + 1 : removedSoFar;
    }, Promise.resolve(0));
};
