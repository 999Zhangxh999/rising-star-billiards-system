package com.billiard.manage.statistics;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
import com.billiard.manage.booking.BookingService;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.Store;
import com.billiard.manage.consumption.OrderService;
import com.billiard.manage.table.TableService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReportService {
    public record Entry(String id, String businessDayId, String tableId, String type, String channel,
                        String status, BigDecimal faceAmount, BigDecimal actualAmount, LocalDateTime startedAt,
                        LocalDateTime endedAt, long seconds, boolean needsRevenueCorrection, int dailyNo) {}
    public record Summary(String businessDayId, BigDecimal regularActual, BigDecimal groupFace,
                          BigDecimal groupActual, BigDecimal depositRevenue, BigDecimal totalActual,
                          long unconfirmedGroupCount, long orderCount, long occupiedCount, long activeBookingCount,
                          long pendingCorrections, LocalDateTime serverTime) {}
    public record Breakdown(String key, long orderCount, BigDecimal faceAmount, BigDecimal actualAmount,
                            long seconds, BigDecimal regularActual, BigDecimal groupActual, long unconfirmedGroupCount) {}
    private final OrderService orders;
    private final BookingService bookings;
    private final DayService days;
    private final Store store;
    private final TableService tables;

    public ReportService(OrderService orders, BookingService bookings, DayService days, Store store, TableService tables) {
        this.orders = orders;
        this.bookings = bookings;
        this.days = days;
        this.store = store;
        this.tables = tables;
    }

    public String resolve(String requested) {
        if (requested != null) return requested;
        var current = days.current();
        if (current != null) return current.id();
        var history = days.history();
        return history.isEmpty() ? null : history.getFirst().id();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<Entry> ledger(String day, String table, String channel) {
        if (day == null) return List.of();
        List<Entry> entries = new ArrayList<>();
        var now = store.now();
        for (var o : orders.list(day)) {
            if (o.voidReason() != null) continue;
            var end = o.endedAt() == null ? now : o.endedAt();
            if (o.group() && end.isAfter(o.plannedEndAt())) end = o.plannedEndAt();
            entries.add(new Entry(o.id(), day, o.tableId(), o.type(), o.channel(), o.status(),
                    o.faceAmount(), o.actualAmount(), o.startedAt(), o.endedAt(),
                    Duration.between(o.startedAt(), end).toSeconds(), false, o.dailyNo()));
        }
        for (var b : bookings.records(day)) {
            if (b.depositRevenue() == null) continue;
            boolean correction = b.depositRevenue().signum() > 0 && bookings.refunded(b.id());
            entries.add(new Entry(b.id(), day, b.tableId(), "DEPOSIT", "DEPOSIT", b.status().name(),
                    null, b.depositRevenue(), b.timedOutAt(), null, 0, correction, b.dailyNo()));
        }
        if (table != null) entries = splitByTable(day, entries);
        return entries.stream().filter(e -> table == null || e.tableId.equals(table))
                .filter(e -> channel == null || e.channel.equals(channel))
                .sorted(Comparator.comparing(Entry::startedAt).reversed()).toList();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Summary overview(String day) {
        var rows = ledger(day, null, null);
        var regular = sum(rows, "REGULAR", false);
        var group = sum(rows, "GROUP", false);
        var deposit = sum(rows, "DEPOSIT", false);
        var live = tables.list(false, false);
        return new Summary(day, regular, sum(rows, "GROUP", true), group, deposit,
                regular.add(group).add(deposit), rows.stream().filter(e -> e.type.equals("GROUP") && e.actualAmount == null).count(),
                rows.stream().filter(e -> !e.type.equals("DEPOSIT")).count(),
                live.stream().filter(t -> t.status().startsWith("IN_USE")).count(),
                live.stream().filter(t -> t.status().equals("RESERVED") && !t.pendingPayment()).count(),
                rows.stream().filter(Entry::needsRevenueCorrection).count(), store.now());
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<Breakdown> breakdown(String day, boolean byTable) {
        var rows = ledger(day, null, null);
        if (byTable) return tableBreakdown(day, rows);
        return rows.stream()
                .collect(Collectors.groupingBy(Entry::channel, TreeMap::new, Collectors.toList()))
                .entrySet().stream().map(kv -> {
                    var list = kv.getValue();
                    return new Breakdown(kv.getKey(), list.size(), sum(list, null, true), sum(list, null, false),
                            list.stream().mapToLong(Entry::seconds).sum(), sum(list, "REGULAR", false), sum(list, "GROUP", false),
                    list.stream().filter(e -> "GROUP".equals(e.type()) && e.actualAmount() == null).count());
                }).toList();
    }

    private List<Breakdown> tableBreakdown(String day, List<Entry> rows) {
        if (rows.isEmpty()) return List.of();
        var allocated = splitByTable(day, rows).stream().collect(Collectors.groupingBy(Entry::tableId,
                TreeMap::new, Collectors.toList()));
        return allocated.entrySet().stream().map(kv -> {
            var list = kv.getValue();
            return new Breakdown(kv.getKey(), list.size(), sum(list, null, true), sum(list, null, false),
                    list.stream().mapToLong(Entry::seconds).sum(), sum(list, "REGULAR", false), sum(list, "GROUP", false),
                    list.stream().filter(e -> "GROUP".equals(e.type()) && e.actualAmount() == null).count());
        }).toList();
    }

    private List<Entry> splitByTable(String day, List<Entry> rows) {
        var moves = orders.transfers(day).stream().collect(Collectors.groupingBy(OrderService.Transfer::orderId));
        var rates = new HashMap<String, BigDecimal>();
        for (var order : orders.list(day)) rates.put(order.id(), order.hourlyRate());
        List<Entry> result = new ArrayList<>();
        for (var row : rows) {
            if ("DEPOSIT".equals(row.type())) continue;
            var path = moves.get(row.id());
            if (path == null) {
                result.add(row);
                continue;
            }
            Map<String, Long> seconds = new LinkedHashMap<>();
            Map<String, BigDecimal> weights = new LinkedHashMap<>();
            long elapsed = 0;
            boolean missing = false;
            for (var move : path) {
                long end = Duration.between(row.startedAt(), move.movedAt()).toSeconds();
                missing |= segment(seconds, weights, move.fromTableId(), end - elapsed, move.fromRate());
                elapsed = end;
            }
            missing |= segment(seconds, weights, row.tableId(), row.seconds() - elapsed, rates.get(row.id()));
            BigDecimal total = weights.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
            if (missing || total.signum() == 0) {
                // Preserve actual time on each table. Never invent a rate for historical orders.
                weights.replaceAll((k, v) -> BigDecimal.ZERO);
                weights.put("UNALLOCATED", BigDecimal.ONE);
                total = BigDecimal.ONE;
            }
            BigDecimal cumulative = BigDecimal.ZERO;
            for (var part : weights.entrySet()) {
                var next = cumulative.add(part.getValue());
                result.add(new Entry(row.id(), day, part.getKey(), row.type(), row.channel(), row.status(),
                        portion(row.faceAmount(), cumulative, next, total),
                        portion(row.actualAmount(), cumulative, next, total),
                        row.startedAt(), row.endedAt(), seconds.getOrDefault(part.getKey(), 0L), false, row.dailyNo()));
                cumulative = next;
            }
        }
        return result;
    }

    private boolean segment(Map<String, Long> seconds, Map<String, BigDecimal> weights,
                            String id, long duration, BigDecimal rate) {
        seconds.merge(id, duration, Long::sum);
        weights.merge(id, rate == null ? BigDecimal.ZERO : rate.multiply(BigDecimal.valueOf(duration)), BigDecimal::add);
        return rate == null && duration > 0;
    }

    // Differences of rounded cumulative shares preserve the final cent even after multiple transfers.
    private BigDecimal portion(BigDecimal amount, BigDecimal before, BigDecimal after, BigDecimal total) {
        if (amount == null) return null;
        return amount.multiply(after).divide(total, 2, RoundingMode.HALF_UP)
                .subtract(amount.multiply(before).divide(total, 2, RoundingMode.HALF_UP));
    }

    private BigDecimal sum(List<Entry> rows, String type, boolean face) {
        return rows.stream().filter(e -> type == null || type.equals(e.type))
                .map(face ? Entry::faceAmount : Entry::actualAmount).filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
    }
}
