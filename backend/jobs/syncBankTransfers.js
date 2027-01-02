// Closes refunds and payouts whose payOS transfer has arrived, reopens those that failed.
import "dotenv/config";
import { runWithJobLock, runJobScript } from "./lib/jobLock.js";
import { syncBankTransfers } from "../services/bankTransfer.service.js";

const LOCK_ID = 782_026_014;
const NAME = "sync-bank-transfers";

const main = () =>
  runWithJobLock(LOCK_ID, NAME, async () => {
    const { done, refused, unknown } = await syncBankTransfers();
    if (done + refused + unknown) console.log(`[${NAME}] arrived ${done}, failed ${refused}, on their way ${unknown}`);
  });

runJobScript(NAME, main);
