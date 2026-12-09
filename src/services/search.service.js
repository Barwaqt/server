import { db, transaction } from "../config/database.js";
import { assert } from "../utils/error.js";
import { pagination } from "../validators/common.validator.js";
import { normalizeSearch, popularTerms } from "../utils/search-terms.js";
export async function recordSearch(value) {
  const term = normalizeSearch(value);
  if (term.length < 2 || term.length > 100) return;
  await db.searchTerm.upsert({
    where: { term },
    create: { term },
    update: { count: { increment: 1 } },
  });
}
// Learned terms are what the homepage shows when "dynamic" is on. Admins need
// to inspect and prune them so test searches do not surface to shoppers.
export async function searchTerms(q) {
  const where = q.search
    ? { term: { contains: q.search, mode: "insensitive" } }
    : {};
  const [items, total] = await Promise.all([
    db.searchTerm.findMany({
      where,
      ...pagination(q),
      orderBy: [{ count: "desc" }, { term: "asc" }],
    }),
    db.searchTerm.count({ where }),
  ]);
  return { items, total, page: q.page, limit: q.limit };
}
export async function deleteSearchTerm(user, value) {
  const term = normalizeSearch(value);
  return transaction(async (tx) => {
    const { count } = await tx.searchTerm.deleteMany({ where: { term } });
    assert(count, 404, "Search term not found");
    await tx.auditLog.create({
      data: { actorId: user.id, action: "SEARCH_TERMS_DELETE", entityId: term },
    });
    return { term, deleted: true };
  });
}
export async function clearSearchTerms(user) {
  return transaction(async (tx) => {
    const { count } = await tx.searchTerm.deleteMany({});
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: "SEARCH_TERMS_CLEAR",
        entityId: "all",
      },
    });
    return { deleted: count };
  });
}
export async function searchSuggestions(settings) {
  const rows =
    settings.dynamic === false
      ? []
      : await db.searchTerm.findMany({
          orderBy: [{ count: "desc" }, { term: "asc" }],
          take: 100,
        });
  return popularTerms(
    settings.terms,
    rows.map((row) => row.term),
    settings.limit ?? 10,
  );
}
