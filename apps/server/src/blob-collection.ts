import type { BlobStore } from "./blobs";
import type { Queryable } from "./db/database";
import { media, signatureRequests, versions } from "./db/schema";

/**
 * How long a blob nobody refers to stays: a save stores the bytes before it writes their row
 * (files/routes.ts), and storing them again renews the time (blobs.ts), so a blob of a save under
 * way is never taken. Gezählt ab dem letzten Speichern, nicht ab dem Ausdünnen: Der Blob einer
 * alten Version geht mit der nächsten Sammlung, deshalb prüft das Backup seine Blobs (backup.ts).
 * Auch ein Löschen, das vor dem erneuten Speichern begann, nimmt ihn nicht mit (collectBlobs).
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
  // Nach der Liste gelesen: Eine Zeile, die inzwischen geschrieben wurde, wird so gesehen. Ein Blob, der
  // inzwischen erneut gespeichert wurde, steht mit seiner alten Zeit in der Liste und wäre nicht jung;
  // deshalb gibt `remove` die gelesene Zeit mit und behält den Blob, wenn sie sich geändert hat (blobs.ts).
  const unused = new Set(unusedBlobs(listed, usedBlobs(db), now));
  return listed
    .filter(({ sha256 }) => unused.has(sha256))
    .reduce(async (count, { sha256, storedAt }) => {
      const removedSoFar = await count;
      return (await blobs.remove(sha256, storedAt)) ? removedSoFar + 1 : removedSoFar;
    }, Promise.resolve(0));
};
