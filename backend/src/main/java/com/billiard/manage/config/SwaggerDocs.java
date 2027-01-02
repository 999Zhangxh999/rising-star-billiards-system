package com.billiard.manage.config;

import io.swagger.v3.oas.annotations.Hidden;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.media.StringSchema;
import io.swagger.v3.oas.models.parameters.HeaderParameter;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.tags.Tag;
import java.util.List;
import java.util.Map;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.core.io.ClassPathResource;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import static java.util.Map.entry;

@Hidden
@RestController
@ConditionalOnProperty(name = "springdoc.swagger-ui.enabled", havingValue = "true")
class SwaggerDocs {
    @GetMapping(value = "/swagger-ui/index.html", produces = "text/html;charset=UTF-8")
    ClassPathResource index() {
        return new ClassPathResource("swagger/index.html");
    }

    @GetMapping(value = "/swagger-ui/bilingual.js", produces = "text/javascript;charset=UTF-8")
    ClassPathResource labels() {
        return new ClassPathResource("swagger/bilingual.js");
    }

    private static final Map<String, String> TITLES = Map.ofEntries(
            entry("adminBookings", "全部预约明细 / All bookings by business day"),
            entry("appealList", "筛选押金申诉 / List deposit appeals"),
            entry("appealDetail", "查看押金申诉 / Appeal details"),
            entry("decideAppeal", "同意或驳回申诉 / Decide appeal"),
            entry("appeals", "我的押金申诉 / My appeals"),
            entry("appeal", "提交押金申诉 / Submit appeal"),
            entry("home", "顾客首页 / Customer home"),
            entry("store", "门店信息 / Store info"),
            entry("table", "查看球台详情 / Table details"),
            entry("map", "查看选台地图 / Table map"),
            entry("active", "当前待支付或有效预约 / Current reservation"),
            entry("cancelPayment", "取消支付并释放锁台 / Cancel pending payment"),
            entry("authorizePhone", "授权手机号 / Authorize phone"),
            entry("nickname", "修改昵称 / Edit nickname"),
            entry("time", "沙盒时钟 / Sandbox time"),
            entry("clock", "调整沙盒时间 / Set sandbox time"),
            entry("openStore", "模拟开班 / Simulate opening"),
            entry("closeStore", "模拟收班 / Simulate closing"),
            entry("deposit", "模拟押金配置 / Sandbox deposit"),
            entry("refundMode", "模拟退款模式 / Sandbox refund mode"),
            entry("verify", "模拟到店 / Simulate arrival"),
            entry("openSession", "模拟开台 / Simulate table opening"),
            entry("closeSession", "模拟关台 / Simulate table closing"),
            entry("resume", "模拟恢复预约 / Simulate resuming"),
            entry("resolve", "模拟处理与退款到账 / Simulate resolution"),
            entry("confirmRefund", "模拟原路退款到账 / Simulate refund success"),
            entry("reset", "清空内存沙盒并重建数据 / Reset sandbox"),
            entry("changeCredentials", "改密或强制下线（省略 newPassword 则下线） / Rotate credentials or revoke sessions"),
            entry("refundSummary", "押金账务异常与超时任务 / Deposit reconciliation"),
            entry("refundTasks", "查询待处理退款（前100笔） / Pending refunds"),
            entry("retryRefund", "重新核对已暂停退款 / Resume refund reconciliation"),
            entry("login", "营业员或老板登录 / Staff or admin login"),
            entry("wx", "顾客模拟登录 / Mock customer login"),
            entry("me", "查询当前身份与在岗状态 / Current user and duty"),
            entry("refresh", "刷新令牌 / Refresh session"),
            entry("logout", "退出登录 / Sign out"),
            entry("ticket", "获取吧台连接票据 / WebSocket ticket"),
            entry("config", "设置球台及麻将室共用押金 / Set shared booking deposit"),
            entry("staff", "查询球台状态 / List tables"),
            entry("customer", "查看可预约球台 / Customer table availability"),
            entry("add", "新增球台 / Create table"),
            entry("edit", "修改球台资料、启停或预约开关 / Update table settings"),
            entry("pause", "暂停或恢复线上预约 / Pause or resume bookings"),
            entry("create", "创建待支付预约 / Create pending booking"),
            entry("detail", "查询本人预约 / Booking details"),
            entry("cancel", "取消预约并退押金 / Cancel and refund"),
            entry("queue", "查询预约队列 / Booking queue"),
            entry("phone", "查看完整手机号并记录审计 / Reveal phone and log access"),
            entry("arrive", "预约到店开台 / Check in and open table"),
            entry("refund", "迟到通融退押金 / Refund late arrival"),
            entry("revenue", "登记超时押金收入 / Record forfeited deposit"),
            entry("pay", "模拟押金支付成功 / Simulate payment"),
            entry("open", "现场开台 / Open walk-in session"),
            entry("close", "关台结账 / Close session"),
            entry("packages", "查询团购套餐 / List group deals"),
            entry("createPackage", "新增团购套餐 / Create group deal"),
            entry("deletePackage", "删除团购套餐（保留已有订单） / Delete group deal"),
            entry("editPackage", "修改或启停团购套餐 / Update group deal"),
            entry("voidSession", "撤销误开台 / Void active session"),
            entry("maintenance", "设置维修状态 / Toggle maintenance"),
            entry("hourlyRate", "设置同类场地每小时价格 / Set type rate"),
            entry("liveOrders", "查询所有在用消费单及换台记录（含跨日） / Live orders and transfers"),
            entry("transfers", "查询换台记录 / List transfers"),
            entry("searchBookings", "按日期、手机号与场地查预约 / Search reservations"),
            entry("transfer", "消费中换台 / Transfer session"),
            entry("continuation", "设置到期转常规 / Schedule regular session"),
            entry("amount", "更正本营业日金额 / Correct current-day amount"),
            entry("list", "按营业日查询消费单 / List session orders by business day"),
            entry("clockIn", "打卡并开启营业日 / Clock in and open day"),
            entry("staffDays", "吧台可查询营业日 / Business dates for staff"),
            entry("current", "查看当前班次 / Current shift"),
            entry("attendance", "查询考勤 / Attendance records"),
            entry("overview", "查看经营概览 / Business overview"),
            entry("actual", "录入或修改团购实收 / Update group deal receipts"),
            entry("ledger", "查询账目明细 / Ledger entries"),
            entry("breakdown", "按渠道或球台汇总 / Report breakdown"),
            entry("correct", "日结后更正原营业日账目 / Correct closed-day entry"));

    private static final Map<String, String> FIELDS = Map.ofEntries(
            entry("username", "营业员或老板账号"), entry("password", "登录密码"),
            entry("refreshToken", "刷新令牌"), entry("accessToken", "访问令牌"),
            entry("name", "姓名或昵称"), entry("role", "角色"), entry("id", "记录编号"),
            entry("businessDayId", "原营业日 ID"), entry("targetId", "消费单或预约 ID"),
            entry("amount", "金额（元）"), entry("actualAmount", "实际到账金额（元）"),
            entry("expectedAmount", "更正前的金额（元）"), entry("faceAmount", "团购表面金额（元）"),
            entry("field", "更正字段"), entry("reason", "操作原因"), entry("tableId", "球台 ID"),
            entry("packageId", "团购套餐 ID"), entry("oldSystemOpened", "旧客户端兼容字段，可省略"),
            entry("mapX", "横坐标百分比"), entry("mapY", "纵坐标百分比"),
            entry("fromTableId", "当前球台 ID"), entry("toTableId", "目标球台 ID"),
            entry("continueAsRegular", "团购到期自动转常规"), entry("minutes", "套餐时长，正整数分钟"),
            entry("includeDisabled", "包含停用套餐"), entry("enabled", "是否启用"), entry("reservationPaused", "暂停线上预约，保留已有预约和现场开台"),
            entry("allTablesCleared", "全场已清台"), entry("noTablesInUse", "无使用中球台"),
            entry("lightsOff", "台灯已全部关闭"), entry("page", "页码，从 1 开始"),
            entry("size", "每页条数，最多 100"), entry("status", "预约或申诉状态"),
            entry("result", "同意 ACCEPTED 或驳回 REJECTED"), entry("note", "处理备注，最多 200 字"),
            entry("description", "申诉说明，最多 200 字"), entry("tab", "预约历史分类，默认 ALL"),
            entry("channel", "收入渠道"), entry("paymentNo", "支付单号"),
            entry("action", "暂停或恢复预约"), entry("starRefresh", "营业员刷新凭据"));

    @Bean
    OpenApiCustomizer bilingualDocs() {
        return api -> {
            api.setInfo(new Info().title("明日之星台球厅 / Rising Star API").version("v1")
                    .description("""
                        先执行登录接口，复制 data.accessToken，点击「授权 Authorize」粘贴令牌，无需输入 Bearer。
                        可先用 GET /auth/me 核对身份。写操作会修改当前数据库。\n
                        Log in, authorize with the access token, then verify your role. Writes affect the current database.
                        """));
            api.setTags(List.of(tag("auth", "登录与身份认证"), tag("table", "球台、麻将室与押金配置"),
                    tag("booking", "预约与到店"), tag("management", "管理端预约与申诉"),
                    tag("portal", "顾客预约与票根"), tag("portal-dev", "内存沙盒演示"), tag("mock-payment", "模拟支付"),
                    tag("day", "营业日与打卡"), tag("order", "开台与消费"),
                    tag("report", "经营报表与考勤"), tag("correction", "日结更正与审计")));
            api.getComponents().addSecuritySchemes("Bearer", new SecurityScheme()
                    .type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")
                    .description("只粘贴 accessToken / Paste the token only"));
            api.getPaths().forEach((path, item) -> item.readOperationsMap().forEach((method, op) -> {
                String key = op.getOperationId().replaceFirst("_\\d+$", "");
                String summary = switch (key) {
                    case "list" -> path.contains("/customer/") ? "我的预约历史 / My booking history" : TITLES.get(key);
                    case "me" -> path.contains("/customer/") ? "顾客资料 / Customer profile" : TITLES.get(key);
                    case "close" -> path.contains("clock-out") ? "日结并下班 / Close day and clock out" : TITLES.get(key);
                    case "history" -> path.endsWith("corrections") ? "查询更正审计 / Correction history"
                            : path.endsWith("reservations") ? "我的预约历史 / My booking history" : "查询营业日 / Business days";
                    default -> TITLES.get(key);
                };
                if (summary != null) op.setSummary(summary);
                if (!List.of("login", "wx", "refresh").contains(key)) {
                    op.addSecurityItem(new SecurityRequirement().addList("Bearer"));
                }
                if (op.getParameters() != null) op.getParameters().forEach(param -> {
                    String name = param.getName();
                    if (FIELDS.containsKey(name)) param.setDescription(FIELDS.get(name));
                    if ("action".equals(name)) param.setSchema(new StringSchema()._enum(List.of("pause", "resume")));
                    if ("kind".equals(name)) {
                        boolean report = path.contains("/reports/");
                        param.setDescription(report ? "按渠道或球台" : "常规或团购开台");
                        param.setSchema(new StringSchema()._enum(report ? List.of("channels", "tables") : List.of("regular", "group")));
                    }
                });
                if (!method.name().equals("GET") && !path.contains("/auth/")
                        && (!path.contains("/dev/") || path.contains("/dev/payments/"))) {
                    op.addParametersItem(new HeaderParameter().name("Idempotency-Key").required(true)
                            .schema(new StringSchema().format("uuid"))
                            .description("幂等键。新操作生成新 UUID，同一请求重试复用 / Reuse only for retries"));
                }
            }));
            api.getComponents().getSchemas().forEach((model, schema) -> {
                if (schema.getProperties() == null) return;
                schema.getProperties().forEach((name, value) -> {
                    if (!(value instanceof io.swagger.v3.oas.models.media.Schema<?> field)) return;
                    if (FIELDS.containsKey(name)) field.setDescription(FIELDS.get(name));
                    if ("code".equals(name)) field.setDescription(switch (model) {
                        case "Edit" -> "球台编号";
                        case "Wx" -> "四位模拟登录码";
                        default -> "业务响应码";
                    });
                    if ("type".equals(name)) field.setDescription("Edit".equals(model) ? "球台类型" : "开台类型 REGULAR 或 GROUP");
                    if ("PackageEdit".equals(model)) {
                        switch (name.toString()) {
                            case "name" -> field.description("套餐名称").example("美团 2 小时");
                            case "channel" -> field.description("套餐渠道 MEITUAN、DOUYIN 或 OTHER").example("MEITUAN");
                            case "minutes" -> field.setExample(120);
                            case "faceAmount" -> field.setExample("58.00");
                        }
                    }
                    if ("Decision".equals(model) && "result".equals(name)) field.setExample("ACCEPTED");
                    if ("Appeal".equals(model) && "reason".equals(name)) field.setExample("OVERDUE_DISPUTE");
                    if ("Wx".equals(model)) field.setExample("1234");
                    if ("username".equals(name)) field.setExample("admin01");
                    if ("amount".equals(name)) field.setExample("20.00");
                });
            });
        };
    }

    private static Tag tag(String name, String description) {
        return new Tag().name(name + "-controller").description(description);
    }
}
