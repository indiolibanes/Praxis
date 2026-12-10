"""SQLite contract checks only; these do not replace Wrangler/D1 integration tests."""
import pathlib
import sqlite3
import unittest

SCHEMA = pathlib.Path(__file__).parents[1] / 'migrations' / '0001_initial.sql'

class SchemaTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.execute('PRAGMA foreign_keys=ON')
        self.db.executescript(SCHEMA.read_text())
        self.db.execute("INSERT INTO companies VALUES ('c','Example',NULL,NULL,NULL,NULL,NULL,'t','t')")
        self.db.execute("INSERT INTO platforms VALUES ('p','Example platform',NULL,NULL,'t')")
        self.db.execute("INSERT INTO applications(id,reference_number,company_id,platform_id,role,canonical_url,status,created_at,updated_at) VALUES ('a',1,'c','p','Role','https://example.test/job','submitted','t','t')")
        self.db.execute("INSERT INTO questions(id,application_id,question_text,verification_status,created_at,updated_at) VALUES ('q','a','Question?','unknown','t','t')")
        self.db.execute("INSERT INTO answers(id,question_id,created_at,updated_at) VALUES ('answer','q','t','t')")

    def test_duplicate_canonical_url_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO applications(id,reference_number,company_id,role,canonical_url,status,created_at,updated_at) VALUES ('b',2,'c','Other','https://example.test/job','submitted','t','t')")

    def test_submitted_history_is_immutable(self):
        self.db.execute("INSERT INTO answer_versions(id,answer_id,version_number,content,author_type,verification_status,created_at) VALUES ('v1','answer',1,'Original','human','submitted_confirmed','t')")
        self.db.execute("UPDATE answers SET current_version_id='v1', submitted_version_id='v1' WHERE id='answer'")
        self.db.execute("INSERT INTO answer_versions(id,answer_id,version_number,content,author_type,verification_status,created_at) VALUES ('v2','answer',2,'Revision','human','draft','t')")
        self.db.execute("UPDATE answers SET current_version_id='v2' WHERE id='answer'")
        with self.assertRaises(sqlite3.IntegrityError): self.db.execute("UPDATE answer_versions SET content='changed' WHERE id='v1'")
        with self.assertRaises(sqlite3.IntegrityError): self.db.execute("UPDATE answers SET submitted_version_id='v2' WHERE id='answer'")
        self.assertEqual(self.db.execute("SELECT content FROM answer_versions WHERE id=(SELECT submitted_version_id FROM answers WHERE id='answer')").fetchone()[0], 'Original')

    def test_draft_cannot_be_marked_submitted(self):
        self.db.execute("INSERT INTO answer_versions(id,answer_id,version_number,content,author_type,verification_status,created_at) VALUES ('v','answer',1,'Draft','ai_generated','draft','t')")
        with self.assertRaises(sqlite3.IntegrityError): self.db.execute("UPDATE answers SET submitted_version_id='v' WHERE id='answer'")

    def test_foreign_keys_and_constraints(self):
        with self.assertRaises(sqlite3.IntegrityError): self.db.execute("INSERT INTO questions(id,application_id,question_text,verification_status,created_at,updated_at) VALUES ('orphan','missing','Q','unknown','t','t')")
        with self.assertRaises(sqlite3.IntegrityError): self.db.execute("UPDATE applications SET advertised_salary_min=500, advertised_salary_max=100 WHERE id='a'")

    def test_backup_restore_empty_isolated_db(self):
        other = sqlite3.connect(':memory:')
        self.db.commit()
        self.db.backup(other)
        self.assertEqual(other.execute('SELECT role FROM applications').fetchone(), ('Role',))
        self.assertEqual(other.execute('PRAGMA integrity_check').fetchone(), ('ok',))
        other.close()

if __name__ == '__main__': unittest.main()
