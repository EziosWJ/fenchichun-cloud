-- +goose Up
CREATE TABLE patrol_plan (
  point_id BIGINT PRIMARY KEY REFERENCES patrol_point (id) ON DELETE CASCADE,
  required BOOLEAN NOT NULL DEFAULT FALSE,
  yellow_minutes INTEGER NOT NULL DEFAULT 120,
  red_minutes INTEGER NOT NULL DEFAULT 240,
  started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by BIGINT REFERENCES sys_user (id),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_patrol_plan_yellow CHECK (yellow_minutes > 0),
  CONSTRAINT ck_patrol_plan_red CHECK (red_minutes > yellow_minutes)
);

-- +goose Down
DROP TABLE IF EXISTS patrol_plan;
