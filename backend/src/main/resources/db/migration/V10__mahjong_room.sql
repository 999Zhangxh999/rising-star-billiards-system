-- One room, one occupancy. Coordinates match the 160 x 160 room on the 1640 x 1640 owner plan.
-- Keep the existing table ID, flags, orders and deposit if this room was already provisioned.
INSERT INTO billiard_table (id, code, type, map_x, map_y)
SELECT 'MJ', 'MJ', '麻将室', 12.49, 12.49
WHERE NOT EXISTS (SELECT 1 FROM billiard_table WHERE code = 'MJ' AND type IN ('麻将室', '麻将桌', '麻将', 'MAHJONG'));

UPDATE billiard_table SET code = 'MJ', type = '麻将室', map_x = 12.49, map_y = 12.49
WHERE code = 'MJ' AND type IN ('麻将室', '麻将桌', '麻将', 'MAHJONG');
