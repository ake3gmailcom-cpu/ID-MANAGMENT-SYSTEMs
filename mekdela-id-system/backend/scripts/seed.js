import pg from "pg";
import "dotenv/config";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const roles = [
  ["Super Administrator", "Full system administration"],
  ["Registrar", "Student and staff registration"],
  ["ID Card Officer", "Card approval and issuance"],
  ["Viewer", "Read-only reporting access"],
];

const permissions = [
  ["users.manage", "Manage administrator accounts"],
  ["students.manage", "Manage student records"],
  ["staff.manage", "Manage staff records"],
  ["cards.approve", "Approve ID card applications"],
  ["cards.issue", "Issue approved ID cards"],
  ["cards.revoke", "Revoke issued ID cards"],
  ["reports.view", "View reports"],
];

async function seed() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const [name, description] of roles) {
      await client.query(
        "INSERT INTO roles (name, description) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING",
        [name, description],
      );
    }
    for (const [name, description] of permissions) {
      await client.query(
        "INSERT INTO permissions (name, description) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING",
        [name, description],
      );
    }

    await client.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT r.id, p.id
         FROM roles r
         CROSS JOIN permissions p
        WHERE r.name = 'Super Administrator'
       ON CONFLICT DO NOTHING`,
    );
    await client.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT r.id, p.id
         FROM roles r
         JOIN permissions p ON
           (r.name = 'Registrar' AND p.name IN ('students.manage', 'staff.manage', 'reports.view'))
           OR (r.name = 'ID Card Officer' AND p.name IN ('cards.approve', 'cards.issue', 'cards.revoke', 'reports.view'))
           OR (r.name = 'Viewer' AND p.name = 'reports.view')
       ON CONFLICT DO NOTHING`,
    );
    await client.query("COMMIT");
    console.log("Seeded roles and permissions.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
