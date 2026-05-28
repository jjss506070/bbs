import { err, ok, type Result } from "neverthrow";

import { ValidationError } from "../../shared/types/Error";

import type { VakContext } from "../../shared/types/VakContext";
import type { WriteHashId } from "../domain/write/WriteHashId";

const DUPLICATE_CONTENT_MESSAGE = "同じ内容の投稿はできません。";
const RAPID_POST_MESSAGE = "連続投稿はしばらく待ってから行ってください。";
const URL_POST_MESSAGE = "URLを含む投稿はできません。";
const RAPID_POST_WINDOW_SECONDS = 30;

const urlPattern =
  /(?:https?:\/\/|www\.|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|jp|co|io|info|biz|dev|app|site|xyz|me|tv|cc|tokyo|online|shop|blog)(?:[/?#:]|$))/i;

export const rejectIfContainsUrl = (
  values: Array<string | null | undefined>
): Result<undefined, ValidationError> => {
  if (values.some((value) => value !== null && value !== undefined && urlPattern.test(value))) {
    return err(new ValidationError(URL_POST_MESSAGE));
  }

  return ok(undefined);
};

export const rejectIfDuplicateContent = async (
  { sql, logger }: VakContext,
  content: string
): Promise<Result<undefined, Error>> => {
  const trimmedContent = content.trim();

  const result = await sql<{ exists: boolean }[]>`
    SELECT EXISTS(
      SELECT 1
      FROM responses
      WHERE TRIM(response_content) = ${trimmedContent}
      LIMIT 1
    ) AS exists
  `;

  if (result[0]?.exists) {
    logger.warn({
      operation: "postRestriction",
      message: "Duplicate response content rejected",
    });
    return err(new ValidationError(DUPLICATE_CONTENT_MESSAGE));
  }

  return ok(undefined);
};

export const rejectIfRapidPost = async (
  { sql, logger }: VakContext,
  hashId: WriteHashId
): Promise<Result<undefined, Error>> => {
  const result = await sql<{ posted_at: Date }[]>`
    SELECT posted_at
    FROM responses
    WHERE hash_id = ${hashId.val}
    ORDER BY posted_at DESC
    LIMIT 1
  `;

  const latestPost = result[0];
  if (!latestPost) {
    return ok(undefined);
  }

  const elapsedMs = Date.now() - latestPost.posted_at.getTime();
  if (elapsedMs < RAPID_POST_WINDOW_SECONDS * 1000) {
    logger.warn({
      operation: "postRestriction",
      hashId: hashId.val,
      elapsedMs,
      message: "Rapid post rejected",
    });
    return err(new ValidationError(RAPID_POST_MESSAGE));
  }

  return ok(undefined);
};
