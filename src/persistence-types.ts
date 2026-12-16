// Structural subset of the D1 API used by the domain. Batch tuples retain
// the row type and position of each input statement, including empty results.
export type Scalar = string | number | null;
export type Row = Record<string, Scalar>;
export type Result<T> = { results: T[]; meta: { changes: number } };
export interface Statement<T> {
  bind(...values: Scalar[]): Statement<T>;
  first(): Promise<T | null>;
  all(): Promise<Result<T>>;
  run(): Promise<Result<T>>;
}
export interface Database {
  prepare<T = Row>(sql: string): Statement<T>;
  batch<const Rows extends readonly unknown[]>(
    statements: { [I in keyof Rows]: Statement<Rows[I]> }
  ): Promise<{ [I in keyof Rows]: Result<Rows[I]> }>;
}
