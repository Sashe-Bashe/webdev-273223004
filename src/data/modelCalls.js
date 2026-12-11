export const record = (db, { userId, source, reason, inputChars, ms }) =>
  db.query('INSERT INTO model_calls (user_id, source, reason, input_chars, ms) VALUES ($1, $2, $3, $4, $5)', [
    userId, source, reason, inputChars, ms,
  ]);
