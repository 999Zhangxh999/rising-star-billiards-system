-- Coordinates are centers on the supplied 1640 x 1640 reference plan, in percent.
INSERT INTO billiard_table(id,code,type,map_x,map_y) VALUES
  ('1','01','星牌斯诺克',60.49,28.63),
  ('2','02','星牌斯诺克',41.37,28.63),
  ('3','03','脸谱斯诺克',21.07,28.63),
  ('4','04','金腿',21.07,46.98),
  ('5','05','金腿',21.07,64.93),
  ('6','06','银腿',41.37,49.41),
  ('7','07','银腿',60.49,49.41),
  ('8','08','银腿',79.61,49.41),
  ('9','09','赛台',79.61,67.37),
  ('10','10','赛台',60.49,67.37),
  ('11','11','赛台',41.37,67.37);
-- Sample offers only. No purchase or coupon redemption here.
INSERT INTO group_package VALUES
  ('mt3','美团 3 小时','MEITUAN',180,88.00),
  ('dy2','抖音 2 小时','DOUYIN',120,58.00);
