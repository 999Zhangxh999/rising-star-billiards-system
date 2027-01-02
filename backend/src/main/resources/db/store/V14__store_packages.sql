-- Jan 2027 screenshots. Staff check promotion eligibility on the external platform.
-- Retire only unmodified demo offers. Preserve prior orders and staff edits.
UPDATE group_package SET enabled=FALSE WHERE applicable_type IS NULL AND (
  (id='mt3' AND channel='MEITUAN' AND name='美团 3 小时' AND minutes=180 AND face_amount=88.00)
  OR (id='dy2' AND channel='DOUYIN' AND name='抖音 2 小时' AND minutes=120 AND face_amount=58.00)
);
INSERT INTO group_package(id,name,channel,minutes,face_amount,enabled,applicable_type) VALUES
  ('store-01','中八 1小时 · 不限时段','MEITUAN',60,16.80,TRUE,'普台'),
  ('store-02','中八 2小时 · 全天神券','MEITUAN',120,29.80,TRUE,'普台'),
  ('store-03','中八 2小时 · 10:00–13:00可用','MEITUAN',120,19.90,TRUE,'普台'),
  ('store-04','星牌斯诺克 1小时 · 新客','MEITUAN',60,34.80,TRUE,'星牌斯诺克'),
  ('store-05','星牌脸谱斯诺克 2小时 · 新客','MEITUAN',120,91.80,TRUE,'脸谱斯诺克'),
  ('store-06','中八 2小时 · 品质体验新客','MEITUAN',120,53.00,TRUE,'普台'),
  ('store-07','星牌脸谱斯诺克 1小时 · 神券','MEITUAN',60,46.80,TRUE,'脸谱斯诺克'),
  ('store-08','星牌斯诺克 2小时 · 新客','MEITUAN',120,81.80,TRUE,'星牌斯诺克'),
  ('store-09','中八普台 1小时','DOUYIN',60,13.50,TRUE,'普台'),
  ('store-10','中八普台 2小时','DOUYIN',120,32.00,TRUE,'普台'),
  ('store-11','星牌斯诺克 2小时 · 提前1小时预约','DOUYIN',120,85.50,TRUE,'星牌斯诺克'),
  ('store-12','银腿中八 1小时 · 提前1小时预约','DOUYIN',60,22.50,TRUE,'银腿'),
  ('store-13','星牌斯诺克 1小时 · 提前1小时预约','DOUYIN',60,35.50,TRUE,'星牌斯诺克'),
  ('store-14','金腿中八 1小时 · 提前1小时预约','DOUYIN',60,32.50,TRUE,'金腿'),
  ('store-15','金腿中八 2小时 · 提前1小时预约','DOUYIN',120,65.50,TRUE,'金腿'),
  ('store-16','银腿中八 2小时 · 提前1小时预约','DOUYIN',120,45.50,TRUE,'银腿'),
  ('store-17','脸谱斯诺克 1小时 · 提前1小时预约','DOUYIN',60,50.50,TRUE,'脸谱斯诺克'),
  ('store-18','脸谱斯诺克 2小时 · 提前1小时预约','DOUYIN',120,105.50,TRUE,'脸谱斯诺克');
