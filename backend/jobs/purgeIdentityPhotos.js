// Deletes identity photos that could not be deleted when they should have been.
import "dotenv/config";
import { runWithJobLock, runJobScript } from "./lib/jobLock.js";
import { sweepPhotos } from "../services/kyc/documents.js";

const LOCK_ID = 782_026_015;
const NAME = "purge-identity-photos";

const main = () =>
  runWithJobLock(LOCK_ID, NAME, async () => {
    console.log(`[${NAME}] deleted ${await sweepPhotos()} photo(s)`);
  });

runJobScript(NAME, main);
