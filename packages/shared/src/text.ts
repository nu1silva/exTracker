// Postgres text cannot hold a NUL character: the insert fails, and the API would answer 500.
// Every schema for a text column that people type into uses these two.
export const noNulMessage = 'Remove the null character';
export const hasNoNul = (text: string) => !text.includes('\u0000');
