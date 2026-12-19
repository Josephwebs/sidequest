CREATE TABLE email_accounts (
 email_key TEXT PRIMARY KEY,
 player_id TEXT NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE TABLE login_codes (
 id TEXT PRIMARY KEY,
 email_key TEXT NOT NULL UNIQUE,
 code_hash TEXT NOT NULL,
 link_player TEXT,
 created INTEGER NOT NULL,
 expires INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,
 used INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX login_codes_expires ON login_codes(expires);
--> statement-breakpoint
CREATE TABLE login_sessions (
 token_hash TEXT PRIMARY KEY,
 player_id TEXT NOT NULL,
 expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX login_sessions_player ON login_sessions(player_id);
--> statement-breakpoint
CREATE INDEX login_sessions_expires ON login_sessions(expires);
--> statement-breakpoint
CREATE TABLE login_limits (
 bucket TEXT PRIMARY KEY,
 hits INTEGER NOT NULL,
 expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX login_limits_expires ON login_limits(expires);
