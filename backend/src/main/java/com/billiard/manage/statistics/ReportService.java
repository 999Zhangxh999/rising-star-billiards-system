package com.billiard.manage.statistics;

import java.math.BigDecimal;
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
                        LocalDateTime endedAt, long seconds, boolean needsRevenueCorrection) {}
    public record Summary(String businessDayId, BigDecimal regularActual, BigDecimal groupFace,
                          BigDecimal groupActual, BigDecimal depositRevenue, BigDecimal totalActual,
                          long unconfirmedGroupCount, long orderCount, long occupiedCount, long activeBookingCount,
                          long pendingCorrections, LocalDateTime serverTime) {}
    public record Breakdown(String key, long orderCount, BigDecimal faceAmount, BigDecimal actualAmount,
                            long seconds, BigDecimal regularActual, BigDecimal groupActual) {}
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

    public List<Entry> ledger(String day, String table, String channel) {
        if (day == null) return List.of();
        List<Entry> entries = new ArrayList<>();
        var now = store.now();
        for (var o : orders.list(day)) {
            var end = o.endedAt() == null ? now : o.endedAt();
            if (o.group() && end.isAfter(o.plannedEndAt())) end = o.plannedEndAt();
            entries.add(new Entry(o.id(), day, o.tableId(), o.type(), o.channel(), o.status(),
                    o.faceAmount(), o.actualAmount(), o.startedAt(), o.endedAt(),
                    Duration.between(o.startedAt(), end).toSeconds(), false));
        }
        for (var b : bookings.records(day)) {
            if (b.depositRevenue() == null) continue;
            boolean correction = b.depositRevenue().signum() > 0 && bookings.refunded(b.id());
            entries.add(new Entry(b.id(), day, b.tableId(), "DEPOSIT", "DEPOSIT", b.status().name(),
                    null, b.depositRevenue(), b.timedOutAt(), null, 0, correction));
        }
        return entries.stream().filter(e -> table == null || e.tableId.equals(table))
                .filter(e -> channel == null || e.channel.equals(channel))
                .sorted(Comparator.comparing(Entry::startedAt).reversed()).toList();
    }

    public Summary overview(String day) {
        var rows = ledger(day, null, null);
        var regular = sum(rows, "REGULAR", false);
        var group = sum(rows, "GROUP", false);
        var deposit = sum(rows, "DEPOSIT", false);
        var live = tables.list(false, false);
        return new Summary(day, regular, sum(rows, "GROUP", true), group, deposit,
                regular.add(group).add(deposit), rows.stream().filter(e -> e.type.equals("GROUP") && e.actualAmount == null).count(),
                rows.stream().filter(e -> !e.type.equals("DEPOSIT")).count(),
                live.stream().filter(t -> t.refId() != null).count(),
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
                            list.stream().mapToLong(Entry::seconds).sum(), sum(list, "REGULAR", false), sum(list, "GROUP", false));
                }).toList();
    }

    private List<Breakdown> tableBreakdown(String day, List<Entry> rows) {
        if (rows.isEmpty()) return List.of();
        var moves = orders.transfers(day).stream().collect(Collectors.groupingBy(OrderService.Transfer::orderId));
        Map<String, Long> seconds = new TreeMap<>();
        Map<String, List<Entry>> totals = new HashMap<>();
        for (var row : rows) {
            if ("DEPOSIT".equals(row.type())) continue;
            long elapsed = 0;
            for (var move : moves.getOrDefault(row.id(), List.of())) {
                // Use cumulative seconds so rounding never loses time across multiple moves.
                long untilMove = Duration.between(row.startedAt(), move.movedAt()).toSeconds();
                seconds.merge(move.fromTableId(), untilMove - elapsed, Long::sum);
                elapsed = untilMove;
            }
            seconds.merge(row.tableId(), row.seconds() - elapsed, Long::sum);
            totals.computeIfAbsent(row.tableId(), ignored -> new ArrayList<>()).add(row);
        }
        return seconds.entrySet().stream().map(entry -> {
            var billed = totals.getOrDefault(entry.getKey(), List.of());
            return new Breakdown(entry.getKey(), billed.size(), sum(billed, null, true),
                    sum(billed, null, false), entry.getValue(), sum(billed, "REGULAR", false), sum(billed, "GROUP", false));
        }).toList();
    }

    private BigDecimal sum(List<Entry> rows, String type, boolean face) {
        return rows.stream().filter(e -> type == null || type.equals(e.type))
                .map(face ? Entry::faceAmount : Entry::actualAmount).filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
    }
}
