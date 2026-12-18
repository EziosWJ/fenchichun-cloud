-- +goose Up
UPDATE sys_menu
SET menu_name = '收款确认', update_time = CURRENT_TIMESTAMP
WHERE permission_code = 'grain-settlement:payments'
  AND is_builtin = 1
  AND deleted = 0;

-- +goose Down
UPDATE sys_menu
SET menu_name = '付款审核', update_time = CURRENT_TIMESTAMP
WHERE permission_code = 'grain-settlement:payments'
  AND is_builtin = 1
  AND deleted = 0;
