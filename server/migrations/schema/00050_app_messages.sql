-- +goose Up
CREATE TABLE app_announcement_read (
    user_id bigint NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
    announcement_id bigint NOT NULL REFERENCES sys_announcement(id) ON DELETE CASCADE,
    read_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(user_id, announcement_id)
);

CREATE TABLE dg_message (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES sys_user(id),
    party varchar(80) NOT NULL,
    kind text NOT NULL CHECK (kind IN ('open','due','overdue','confirm','return','reverse')),
    object_id bigint NOT NULL,
    version text NOT NULL,
    title text NOT NULL,
    content text NOT NULL,
    published_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz,
    visible boolean NOT NULL DEFAULT true,
    UNIQUE(user_id, party, kind, object_id, version)
);
CREATE INDEX dg_message_visible ON dg_message(user_id,party,published_at DESC,id DESC) WHERE visible;

-- +goose Down
DROP TABLE dg_message, app_announcement_read;
