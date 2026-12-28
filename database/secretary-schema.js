// Bảng của phần thư ký công việc. Mỗi mục chạy đúng một lần, theo thứ tự.
// user_id là người tạo việc; assignee_id là tài khoản được giao (nếu có).
export default [
  {
    id: 'secretary-001',
    up: async (t) => {
      await t.run(`CREATE TABLE IF NOT EXISTS secretary_tasks (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        note TEXT NOT NULL,
        source TEXT NOT NULL,
        status TEXT NOT NULL,
        priority TEXT NOT NULL,
        due_date TEXT,
        due_time TEXT,
        done_date TEXT,
        remind_days INTEGER NOT NULL,
        assignee_name TEXT NOT NULL,
        assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        assign_state TEXT NOT NULL,
        reply TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      )`);
      await t.run('CREATE INDEX IF NOT EXISTS secretary_tasks_user ON secretary_tasks (user_id, status)');
      await t.run('CREATE INDEX IF NOT EXISTS secretary_tasks_assignee ON secretary_tasks (assignee_id, status)');
      await t.run(`CREATE TABLE IF NOT EXISTS secretary_mail (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        email TEXT NOT NULL,
        verified INTEGER NOT NULL,
        code_hash TEXT NOT NULL,
        code_tries INTEGER NOT NULL,
        code_sent_at BIGINT NOT NULL,
        codes_today INTEGER NOT NULL,
        last_sent TEXT NOT NULL
      )`);
    },
  },
];
