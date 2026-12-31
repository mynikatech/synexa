-- Mandatory lookup data only. Never seed accounts, demo councils or votes.
INSERT INTO "${schemaName}".roles (code, label) VALUES
    ('customer', 'Customer'), ('moderator', 'Moderator'), ('admin', 'Administrator');
INSERT INTO "${schemaName}".council_categories (code, label, sort_order) VALUES
    ('world-affairs', 'World affairs', 1),
    ('science-technology', 'Science & technology', 2),
    ('society', 'Society', 3),
    ('economy', 'Economy', 4),
    ('sport', 'Sport', 5),
    ('education', 'Education', 6);
