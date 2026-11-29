-- =====================================================================
-- XXL-Job 3.4.0 -> 3.5.0 升级脚本 (由打包器随包分发, deploy.sh 在已有库上幂等执行)
-- 执行方式: mysql -f (容忍"已存在"类报错, 重复执行安全)
-- 注: __XXL_ACCESS_TOKEN__ 占位符由打包器在打包时替换为登记的 XXL_JOB_ACCESS_TOKEN,
--     保证执行器注册凭据与 compose PARAMS 的 accessToken 一致 (3.5.0 起令牌落库按执行器组校验)
-- 注意: 脚本自带 USE, 单独手工执行也无需先选库
-- =====================================================================

CREATE DATABASE IF NOT EXISTS `xxl_job` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `xxl_job`;

-- 1. 执行器表：添加 access_token 列
ALTER TABLE `xxl_job_group`
ADD COLUMN `access_token` varchar(255) DEFAULT NULL COMMENT '执行器AccessToken' AFTER `address_list`;

-- 2. 执行器表：创建 app_name 的唯一索引
ALTER TABLE `xxl_job_group` ADD UNIQUE KEY `i_app_name` (`app_name`) USING BTREE;

-- 3. 执行器组：将全部执行器组的 access_token 更新为登记值 (原脚本按 app_name 定点更新, 这里覆盖全部组以免遗漏)
UPDATE `xxl_job_group` SET `access_token` = '__XXL_ACCESS_TOKEN__';

-- 4. 执行器与任务表 name 字段标准化调整；
ALTER TABLE `xxl_job_group` CHANGE `title` `name` VARCHAR(64) NOT NULL COMMENT '执行器名称';
ALTER TABLE `xxl_job_info` CHANGE `job_desc` `name` VARCHAR(255) NOT NULL COMMENT '任务描述';

-- 5. 日志表：添加 alarm_status 索引 (历史数据循环处理由升级方按需手工执行, 打包器不代跑大表 UPDATE)
ALTER TABLE `xxl_job_log`
    ADD INDEX `i_alarm_status` (`alarm_status`);

-- 历史数据循环处理(单次处理1W条, 防止大表执行压力过大) — 样例, 按需手工执行:
-- UPDATE `xxl_job_log`
-- SET `alarm_status` = 1
-- WHERE `alarm_status` = 0
--   AND `handle_code` = 200
-- LIMIT 10000;
