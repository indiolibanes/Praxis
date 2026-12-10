ALTER TABLE applications ADD COLUMN merged_into_id TEXT REFERENCES applications(id);
ALTER TABLE applications ADD COLUMN professional_intro TEXT;
ALTER TABLE applications ADD COLUMN cover_letter TEXT;
ALTER TABLE applications ADD COLUMN selected_skills_json TEXT CHECK(selected_skills_json IS NULL OR json_valid(selected_skills_json));
ALTER TABLE applications ADD COLUMN submission_evidence_json TEXT CHECK(submission_evidence_json IS NULL OR json_valid(submission_evidence_json));
CREATE INDEX applications_merged_into ON applications(merged_into_id);

CREATE TABLE praxis_application_merges (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL UNIQUE REFERENCES applications(id),
  target_id TEXT NOT NULL REFERENCES applications(id),
  source_revision INTEGER NOT NULL,
  target_revision INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  CHECK(source_id <> target_id)
);

CREATE TRIGGER praxis_merge_applications BEFORE INSERT ON praxis_application_merges BEGIN
  SELECT CASE WHEN (SELECT count(*) FROM applications WHERE merged_into_id IS NULL AND
    ((id=NEW.source_id AND revision=NEW.source_revision) OR (id=NEW.target_id AND revision=NEW.target_revision))) <> 2
    THEN RAISE(ABORT, 'merge_revision_conflict') END;
  UPDATE questions SET application_id=NEW.target_id WHERE application_id=NEW.source_id;
  UPDATE attachments SET application_id=NEW.target_id WHERE application_id=NEW.source_id;
  UPDATE application_events SET application_id=NEW.target_id WHERE application_id=NEW.source_id;
  INSERT INTO praxis_opportunity_events(id, opportunity_id, event_type, actor, details, created_at)
    SELECT lower(hex(randomblob(16))), id, 'application_merged', 'owner',
      json_object('from', NEW.source_id, 'to', NEW.target_id), NEW.created_at
    FROM praxis_opportunities WHERE application_id=NEW.source_id;
  UPDATE praxis_opportunities SET application_id=NEW.target_id, revision=revision+1, updated_at=NEW.created_at
    WHERE application_id=NEW.source_id;
  UPDATE applications SET merged_into_id=NEW.target_id, revision=revision+1, updated_at=NEW.created_at WHERE id=NEW.source_id;
  UPDATE applications SET revision=revision+1, updated_at=NEW.created_at WHERE id=NEW.target_id;
  INSERT INTO application_events(id,application_id,event_type,event_at,source,description,created_at)
    SELECT NEW.id,NEW.target_id,'duplicate_merged',NEW.created_at,'praxis',
      json_object('source_reference',reference_number,'source_submitted_at',submitted_at,'source_status',status),
      NEW.created_at FROM applications WHERE id=NEW.source_id;
END;
