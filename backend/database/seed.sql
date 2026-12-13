USE virtual_medic;

INSERT INTO medicines (name, category, description)
VALUES
  ('Paracetamol 500mg', 'Pain relief', 'Common analgesic'),
  ('Amoxicillin 500mg', 'Antibiotic', 'Prescription antibiotic')
ON DUPLICATE KEY UPDATE category = VALUES(category);

INSERT INTO inventory (medicine_id, quantity, min_quantity, unit_price, expiry_date)
SELECT id, 100, 10, 5.00, DATE_ADD(CURRENT_DATE, INTERVAL 1 YEAR)
FROM medicines WHERE name = 'Paracetamol 500mg'
ON DUPLICATE KEY UPDATE quantity = quantity;

INSERT INTO inventory (medicine_id, quantity, min_quantity, unit_price, expiry_date)
SELECT id, 50, 10, 12.50, DATE_ADD(CURRENT_DATE, INTERVAL 1 YEAR)
FROM medicines WHERE name = 'Amoxicillin 500mg'
ON DUPLICATE KEY UPDATE quantity = quantity;
