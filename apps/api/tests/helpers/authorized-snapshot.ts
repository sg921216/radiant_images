// This fixture delays only a completed D1 projection that already contains
// the synthetic, authorized summary. Owner writes use the original binding.
export function afterAuthorizedSnapshot(
  db: D1Database,
  initialMessage: string,
  next: () => Promise<void>,
) {
  const originals = new WeakMap<
    D1PreparedStatement,
    { statement: D1PreparedStatement; sql: string }
  >();
  let observed = false;
  async function completed<T>(value: T, sql: string) {
    if (!observed && containsMessage(value)) {
      if (
        !['client_session_links', 'client_session_grants', 'client_session_details'].every(
          (table) => sql.includes(table),
        )
      )
        throw new Error('Expected one authorized D1 summary projection');
      observed = true;
      await next();
    }
    return value;
  }
  function containsMessage(value: unknown): boolean {
    if (value && typeof value === 'object') return Object.values(value).some(containsMessage);
    return value === initialMessage;
  }
  function wrapStatement(statement: D1PreparedStatement, sql: string) {
    const wrapped: D1PreparedStatement = new Proxy(statement, {
      get(target, key) {
        if (key === 'bind') return (...args: unknown[]) => wrapStatement(target.bind(...args), sql);
        const member = Reflect.get(target, key);
        if (['first', 'all', 'raw', 'run'].includes(String(key)))
          return async (...args: unknown[]) => completed(await member.apply(target, args), sql);
        return typeof member === 'function' ? member.bind(target) : member;
      },
    });
    originals.set(wrapped, { statement, sql });
    return wrapped;
  }
  function wrapDatabase<T extends D1Database | D1DatabaseSession>(database: T): T {
    return new Proxy(database, {
      get(target, key) {
        if (key === 'prepare') return (sql: string) => wrapStatement(target.prepare(sql), sql);
        if (key === 'batch')
          return async (statements: D1PreparedStatement[]) => {
            const entries = statements.map((statement) => originals.get(statement));
            const values = await target.batch(
              statements.map((statement, i) => entries[i]?.statement ?? statement),
            );
            return completed(values, entries.map((entry) => entry?.sql).join(' '));
          };
        if (key === 'withSession')
          return (...args: Parameters<D1Database['withSession']>) =>
            wrapDatabase(db.withSession(...args));
        const member = Reflect.get(target, key);
        return typeof member === 'function' ? member.bind(target) : member;
      },
    });
  }
  return { db: wrapDatabase(db), observed: () => observed };
}
