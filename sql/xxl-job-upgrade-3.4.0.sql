-- =====================================================================
-- XXL-Job 3.3.0 -> 3.4.0 升级脚本 (由打包器随包分发, deploy.sh 在已有库上幂等执行)
-- 执行方式: mysql -f (容忍"已存在"类报错, 重复执行安全)
-- 注意: 脚本自带 USE, 单独手工执行也无需先选库
-- =====================================================================

CREATE DATABASE IF NOT EXISTS `xxl_job` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `xxl_job`;

-- 任务日志表：添加索引
create index I_jobgroup on xxl_job_log (job_group);

-- 执行器表：修改字段长度
alter table xxl_job_group
    modify title varchar(64) not null comment '执行器名称';

-- 执行器注册表：修改自增ID类型
alter table xxl_job_registry
    modify id bigint(20)   NOT NULL AUTO_INCREMENT;

-- 任务表：修改字段长度
alter table xxl_job_info
    modify executor_param text null comment '任务参数';

-- 日志表：修改字段长度
alter table xxl_job_log
    modify executor_param text null comment '任务参数';
