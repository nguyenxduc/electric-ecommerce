// Decides what one chat turn needs: which products go into the context and
// whether the earlier messages still matter.
//
// "Máy đầu tiên còn mấy cái?" names no product. Searched on its own it finds
// unrelated ones, so such a question is read together with the products of the
// last answer and with the last question that did name a subject.

import { fetchRowsByIds } from "../lib/productSearch.js";
import { normalizeText, tokenizeText } from "../lib/vietnamese.js";
import {
  findComparedProducts,
  findNamedProducts,
  pickConfidentSubset,
  retrieveHybrid,
} from "./retrieval.js";

// Product types people ask for. Parts a product also has ("sac", "man hinh",
// "camera", "loa") only count when the question asks which one to pick.
const PRODUCT_TYPE =
  /\b(?:dien thoai|smartphone|laptop|may tinh|tablet|tai nghe|headphone|dong ho|smartwatch|vong deo tay|may anh|ong kinh|chuot|tay cam|may choi game|phu kien|op lung|(?:cu|coc|cap|de) sac|(?:sac|pin) du phong|(?:ban phim|loa|man hinh|camera|sac) (?:nao|khong day|co day|bluetooth|roi))\b/;

const THING =
  "(?:cai|chiec|con|may|em|mau|loai|ban|san pham|laptop|dien thoai|may tinh|may tinh bang|tai nghe|dong ho|may anh|loa|shop)";
const FOLLOW_UP = new RegExp(
  [
    `\\b${THING} (?:nay|do|kia|ay|tren)\\b`,
    `\\b${THING} (?:dau(?: tien)?|thu (?:nhat|hai|ba|tu|nam|[1-5])|so [1-5]|cuoi(?: cung)?|con lai)\\b`,
    "\\b(?:ca hai|ca 2|hai may|2 may|hai cai|2 cai|no|vay|them|nua|khac|tuong tu|thi sao|so voi)\\b",
    "\\b(?:re|dat|tot|nhe|manh|ben|nho|to|lon|moi|nhanh|trau) hon\\b",
  ].join("|")
);

// "Tôi muốn mua laptop" shows five; "chơi game, tầm 30 triệu" then needs other
// ones, so a follow-up always leaves room for a few new results.
const NEW_ROWS_ON_FOLLOW_UP = 3;

const hasFollowUpCue = (text) => FOLLOW_UP.test(normalizeText(text));

/** The question can be searched on its own: it names a product type, a brand or a model. */
const hasOwnSubject = async (prisma, text) =>
  PRODUCT_TYPE.test(normalizeText(text)) || (await findNamedProducts(prisma, text, 1)).length > 0;

const sharesFewWords = (a, b) => {
  const [x, y] = [a, b].map((t) => [...new Set(tokenizeText(t, 3))]);
  if (x.length < 2 || y.length < 2) return false;
  return x.filter((w) => y.includes(w)).length / Math.min(x.length, y.length) < 0.2;
};

/** Ids of the products linked in the latest answer that showed any, in reading order. */
const lastShownIds = (messages, limit) => {
  const shown = messages
    .filter((m) => m.role === "assistant")
    .map((m) => [...m.content.matchAll(/\/product\/[^\s)\]"'<>]*?-p(\d+)\b/g)].map((x) => x[1]))
    .findLast((ids) => ids.length > 0);
  return [...new Set(shown)].slice(0, limit);
};

/** The latest earlier question with its own subject; else the latest question. */
const findSubjectQuestion = async (prisma, questions) => {
  for (const q of questions.toReversed()) if (await hasOwnSubject(prisma, q)) return q;
  return questions.at(-1);
};

/**
 * @param {Array<{role:string, content:string}>} history oldest first, ends with the new question
 * @returns {{rows:Array, shownIds:string[], topicShift:boolean}} rows for the context, the products
 *   shown earlier first (`shownIds`, in the order the customer saw them)
 */
export const resolveTurn = async (prisma, history, { topK = 5, ...search } = {}) => {
  const question = history.at(-1)?.content ?? "";
  if (!question) return { rows: [], shownIds: [], topicShift: false };

  const earlier = history.slice(0, -1);
  const questions = earlier.filter((m) => m.role === "user").map((m) => m.content);

  const compared = await findComparedProducts(prisma, question, topK);
  const ownSubject = compared.length > 0 || (await hasOwnSubject(prisma, question));
  const followUp =
    questions.length > 0 && compared.length === 0 && (!ownSubject || hasFollowUpCue(question));

  const find = async () => {
    if (compared.length > 0) return compared;
    const text =
      followUp && !ownSubject
        ? `${await findSubjectQuestion(prisma, questions)} ${question}`
        : question;
    return pickConfidentSubset(await retrieveHybrid(prisma, text, { topK, ...search }));
  };
  const wantedIds = followUp ? lastShownIds(earlier, topK) : [];
  const [shownRows, found] = await Promise.all([fetchRowsByIds(prisma, wantedIds), find()]);

  // Deleted or hidden products drop out here, so the order is rebuilt from what is left
  const shown = wantedIds.flatMap((id) => shownRows.filter((r) => String(r.id) === id));
  const shownIds = shown.map((r) => String(r.id));
  const fresh = found.filter((r) => !shownIds.includes(String(r.id)));
  return {
    rows: [...shown, ...fresh.slice(0, shown.length > 0 ? NEW_ROWS_ON_FOLLOW_UP : topK)],
    shownIds,
    topicShift:
      questions.length > 0 && !followUp && sharesFewWords(question, questions.at(-1)),
  };
};
