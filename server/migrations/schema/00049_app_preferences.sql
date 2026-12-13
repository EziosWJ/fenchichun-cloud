-- +goose Up
-- Absence of a row means role defaults. An empty JSON array is a saved choice.
CREATE TABLE app_preferences (
    user_id bigint PRIMARY KEY REFERENCES sys_user(id) ON DELETE CASCADE,
    module_ids jsonb NOT NULL CHECK (jsonb_typeof(module_ids) = 'array' AND jsonb_array_length(module_ids) <= 8),
    primary_action text,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE app_preferences;
