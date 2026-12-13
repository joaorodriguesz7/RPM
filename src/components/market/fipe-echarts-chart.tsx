'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { LineChart, type LineSeriesOption } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  type DataZoomComponentOption,
  type GridComponentOption,
  type LegendComponentOption,
  type TooltipComponentOption,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { Table2 } from 'lucide-react';
import type { MarketHistoryPoint, MarketHistorySeries } from '@/shared/api-contracts';
import { formatBrlDisplay } from '@/shared/money';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';

echarts.use([
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  CanvasRenderer,
]);

type FipeChartOption = echarts.ComposeOption<
  | LineSeriesOption
  | GridComponentOption
  | TooltipComponentOption
  | LegendComponentOption
  | DataZoomComponentOption
>;

interface SeriesVisualStyle {
  readonly color: string;
  readonly lineType: 'solid' | 'dashed' | 'dotted' | [number, number, number, number];
  readonly symbol: 'circle' | 'diamond' | 'rect' | 'triangle';
  readonly patternLabel: string;
  readonly strokeDasharray?: string;
}

const CHART_SERIES_STYLES: readonly SeriesVisualStyle[] = [
  {
    color: '#DC7387',
    lineType: 'solid',
    symbol: 'circle',
    patternLabel: 'Linha contínua · círculo',
  },
  {
    color: '#60A5FA',
    lineType: 'dashed',
    symbol: 'diamond',
    patternLabel: 'Linha tracejada · losango',
    strokeDasharray: '6 3',
  },
  {
    color: '#34D399',
    lineType: 'dotted',
    symbol: 'rect',
    patternLabel: 'Linha pontilhada · quadrado',
    strokeDasharray: '2 3',
  },
  {
    color: '#F59E0B',
    lineType: [8, 3, 2, 3],
    symbol: 'triangle',
    patternLabel: 'Traço-ponto · triângulo',
    strokeDasharray: '8 3 2 3',
  },
] as const;

const PT_MONTHS_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const;

function formatMonthShort(ym: string): string {
  const parts = ym.split('-');
  const year = parts[0];
  const monthNum = Number(parts[1]);
  if (!year || !Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
    return ym;
  }
  const monthShort = PT_MONTHS_SHORT[monthNum - 1] ?? parts[1];
  return `${monthShort}/${year.slice(-2)}`;
}

function formatMonthLong(ym: string): string {
  const parts = ym.split('-');
  const year = parts[0];
  const monthNum = Number(parts[1]);
  if (!year || !Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
    return ym;
  }
  const monthShort = PT_MONTHS_SHORT[monthNum - 1] ?? parts[1];
  return `${monthShort}/${year}`;
}

function formatCompactBrlAxis(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (Math.abs(value) >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toFixed(1).replace('.', ',')}M`;
  }
  if (Math.abs(value) >= 1_000) {
    return `R$ ${Math.round(value / 1_000)}k`;
  }
  return `R$ ${Math.round(value)}`;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getSeriesStyle(index: number): SeriesVisualStyle {
  return CHART_SERIES_STYLES[index % CHART_SERIES_STYLES.length] ?? CHART_SERIES_STYLES[0]!;
}

export interface FipeEchartsChartProps {
  seriesList: readonly MarketHistorySeries[];
  defaultShowTable?: boolean;
  className?: string;
}

export function FipeEchartsChart({
  seriesList,
  defaultShowTable = false,
  className,
}: FipeEchartsChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);
  const [showTable, setShowTable] = useState(defaultShowTable);
  const [reducedMotion, setReducedMotion] = useState(false);
  const tableRegionId = useId();

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    return undefined;
  }, []);

  const prepared = useMemo(() => {
    const monthSet = new Set<string>();
    const seriesMaps: Map<string, MarketHistoryPoint>[] = seriesList.map((series) => {
      const map = new Map<string, MarketHistoryPoint>();
      for (const point of series.points) {
        monthSet.add(point.referenceMonth);
        map.set(point.referenceMonth, point);
      }
      return map;
    });

    const months = Array.from(monthSet).sort((a, b) => a.localeCompare(b));
    const totalGaps = seriesList.reduce((sum, s) => sum + s.gapCount, 0);
    const totalObserved = seriesList.reduce((sum, s) => sum + s.observedCount, 0);

    return {
      months,
      seriesMaps,
      totalGaps,
      totalObserved,
    };
  }, [seriesList]);

  const chartAriaLabel = useMemo(() => {
    const names = seriesList.map((s) => s.identityLabel).join(', ');
    const firstMonth = prepared.months[0] ?? '—';
    const lastMonth = prepared.months[prepared.months.length - 1] ?? '—';
    return `Gráfico de série histórica FIPE em reais (BRL) para ${names}, de ${firstMonth} a ${lastMonth}, com ${prepared.totalObserved} cotações observadas e ${prepared.totalGaps} lacunas preservadas sem interpolação.`;
  }, [prepared.months, prepared.totalGaps, prepared.totalObserved, seriesList]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const instance = echarts.init(container, undefined, {
      renderer: 'canvas',
    });
    chartInstanceRef.current = instance;

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        instance.resize();
      });
      observer.observe(container);
    }

    const handleWindowResize = () => instance.resize();
    window.addEventListener('resize', handleWindowResize);

    return () => {
      window.removeEventListener('resize', handleWindowResize);
      observer?.disconnect();
      instance.dispose();
      chartInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = chartInstanceRef.current;
    if (!instance) return;

    const { months, seriesMaps } = prepared;
    const isSingleSeries = seriesList.length === 1;
    const enableSliderZoom = months.length > 18;

    const echartsSeries: LineSeriesOption[] = seriesList.map((series, index) => {
      const style = getSeriesStyle(index);
      const map = seriesMaps[index];
      const dataPoints = months.map((month) => {
        const point = map?.get(month);
        if (!point || point.status === 'gap' || point.priceBrl === null) {
          return null;
        }
        const numeric = Number(point.priceBrl);
        return Number.isFinite(numeric) ? numeric : null;
      });

      const lineSeries: LineSeriesOption = {
        name: series.identityLabel,
        type: 'line',
        data: dataPoints,
        // Mandatory integrity rule: gaps are never interpolated or zeroed
        connectNulls: false,
        smooth: false,
        showSymbol: months.length <= 24,
        symbol: style.symbol,
        symbolSize: 6,
        lineStyle: {
          color: style.color,
          width: index === 0 ? 2.5 : 2.1,
          type: style.lineType,
        },
        itemStyle: {
          color: style.color,
          borderColor: '#111316',
          borderWidth: 1.5,
        },
        emphasis: {
          focus: 'series',
          itemStyle: {
            borderColor: '#F2F1F0',
            borderWidth: 2,
          },
        },
      };

      if (index === 0) {
        lineSeries.areaStyle = {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            {
              offset: 0,
              color: isSingleSeries ? 'rgba(140, 16, 37, 0.30)' : 'rgba(140, 16, 37, 0.14)',
            },
            {
              offset: 1,
              color: 'rgba(140, 16, 37, 0.00)',
            },
          ]),
        };
      }

      return lineSeries;
    });

    const dataZoom: DataZoomComponentOption[] = [
      {
        type: 'inside',
        xAxisIndex: 0,
        filterMode: 'none',
      },
    ];

    if (enableSliderZoom) {
      dataZoom.push({
        type: 'slider',
        xAxisIndex: 0,
        height: 20,
        bottom: 6,
        borderColor: '#353941',
        backgroundColor: '#0D0F13',
        fillerColor: 'rgba(140, 16, 37, 0.25)',
        handleStyle: {
          color: '#DC7387',
          borderColor: '#F2F1F0',
        },
        textStyle: {
          color: '#A5A9B1',
          fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
          fontSize: 10,
        },
      });
    }

    const option: FipeChartOption = {
      backgroundColor: 'transparent',
      animation: !reducedMotion,
      animationDuration: reducedMotion ? 0 : 320,
      animationEasing: 'cubicOut',
      grid: {
        left: 16,
        right: 16,
        top: 20,
        bottom: enableSliderZoom ? 44 : 16,
        containLabel: true,
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#14171D',
        borderColor: '#353941',
        borderWidth: 1,
        padding: [10, 12],
        textStyle: {
          color: '#F2F1F0',
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 12,
        },
        axisPointer: {
          type: 'line',
          lineStyle: {
            color: 'rgba(220, 115, 135, 0.45)',
            width: 1,
            type: 'dashed',
          },
        },
        formatter: (rawParams: unknown) => {
          const items = Array.isArray(rawParams) ? rawParams : [rawParams];
          const first = items[0] as { dataIndex?: number; axisValue?: string } | undefined;
          const monthIndex = first?.dataIndex ?? -1;
          const refMonth = months[monthIndex] ?? first?.axisValue ?? '';

          const header = `<div style="font-family:IBM Plex Mono,monospace;font-size:11px;color:#A5A9B1;margin-bottom:6px;letter-spacing:0.04em;">Referência ${escapeHtml(formatMonthLong(refMonth))} (${escapeHtml(refMonth)})</div>`;

          const rowsHtml = seriesList
            .map((series, idx) => {
              const style = getSeriesStyle(idx);
              const point = seriesMaps[idx]?.get(refMonth);
              const hasPrice = point && point.status === 'observed' && point.priceBrl !== null;
              const formattedValue = hasPrice
                ? `<span style="font-family:IBM Plex Mono,monospace;font-weight:600;color:#F2F1F0;">${escapeHtml(formatBrlDisplay(point.priceBrl!))}</span>`
                : `<span style="font-style:italic;color:#A5A9B1;">Sem cotação registrada (lacuna)</span>`;

              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;margin-top:4px;">
                <span style="display:inline-flex;align-items:center;gap:6px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#E5E7EB;">
                  <span style="display:inline-block;width:9px;height:9px;border-radius:9999px;background:${style.color};flex-shrink:0;"></span>
                  ${escapeHtml(series.identityLabel)}
                </span>
                ${formattedValue}
              </div>`;
            })
            .join('');

          return header + rowsHtml;
        },
      },
      legend: {
        show: false,
      },
      xAxis: {
        type: 'category',
        data: months,
        boundaryGap: false,
        axisLine: {
          lineStyle: { color: '#353941' },
        },
        axisTick: {
          lineStyle: { color: '#353941' },
        },
        axisLabel: {
          color: '#A5A9B1',
          fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
          fontSize: 11,
          formatter: (val: string) => formatMonthShort(val),
        },
      },
      yAxis: {
        type: 'value',
        scale: true,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: {
          lineStyle: {
            color: '#ffffff14',
          },
        },
        axisLabel: {
          color: '#A5A9B1',
          fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
          fontSize: 11,
          formatter: (val: number) => formatCompactBrlAxis(val),
        },
      },
      dataZoom,
      series: echartsSeries,
    };

    instance.setOption(option, { notMerge: true });
  }, [prepared, reducedMotion, seriesList]);

  return (
    <div className={cn('space-y-3', className)}>
      {/* Accessible Multi-Series Legend (Color + Pattern + Observed/Gap Count) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul
          aria-label="Legenda das séries no gráfico FIPE"
          className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs"
        >
          {seriesList.map((series, index) => {
            const style = getSeriesStyle(index);
            return (
              <li
                key={series.vehicleId}
                className="inline-flex items-center gap-2 text-[#E5E7EB]"
                title={`${series.identityLabel} — ${style.patternLabel}`}
              >
                <svg
                  width="24"
                  height="10"
                  viewBox="0 0 24 10"
                  aria-hidden="true"
                  className="shrink-0"
                >
                  <line
                    x1="1"
                    y1="5"
                    x2="23"
                    y2="5"
                    stroke={style.color}
                    strokeWidth="2.2"
                    strokeDasharray={style.strokeDasharray}
                  />
                  {style.symbol === 'circle' ? (
                    <circle cx="12" cy="5" r="3" fill={style.color} stroke="#111316" strokeWidth="1" />
                  ) : style.symbol === 'diamond' ? (
                    <polygon points="12,1.5 15.5,5 12,8.5 8.5,5" fill={style.color} stroke="#111316" strokeWidth="1" />
                  ) : style.symbol === 'rect' ? (
                    <rect x="9" y="2" width="6" height="6" fill={style.color} stroke="#111316" strokeWidth="1" />
                  ) : (
                    <polygon points="12,1.5 15.5,8.5 8.5,8.5" fill={style.color} stroke="#111316" strokeWidth="1" />
                  )}
                </svg>
                <span className="font-medium truncate max-w-[220px] sm:max-w-[280px]">
                  {series.identityLabel}
                </span>
                <span className="font-mono text-[11px] text-[#969AA3]">
                  ({series.observedCount}m{series.gapCount > 0 ? ` · ${series.gapCount} lac.` : ''})
                </span>
              </li>
            );
          })}
        </ul>

        <Button
          variant="ghost"
          size="sm"
          aria-expanded={showTable}
          aria-controls={tableRegionId}
          onClick={() => setShowTable((prev) => !prev)}
        >
          <Table2 className="h-3.5 w-3.5 text-[#DC7387]" aria-hidden="true" />
          <span>{showTable ? 'Ocultar tabela de dados' : 'Ver tabela de dados'}</span>
        </Button>
      </div>

      {/* Solid High-Legibility Chart Surface */}
      <div className="rpm-surface-solid rounded-[14px] bg-[#111316] p-2 sm:p-3">
        <div
          ref={containerRef}
          role="img"
          aria-label={chartAriaLabel}
          className="h-[320px] sm:h-[360px] w-full"
        />
      </div>

      {/* Semantic Accessible Data Table Alternative (WCAG 2.2 AA) */}
      {showTable ? (
        <div
          id={tableRegionId}
          role="region"
          aria-label="Tabela acessível da série histórica FIPE"
          tabIndex={0}
          className="rpm-surface-solid overflow-x-auto rounded-[14px] bg-[#111316] max-h-[360px]"
        >
          <table className="w-full min-w-[460px] border-collapse text-left text-xs">
            <caption className="sr-only">
              Valores mensais de referência FIPE em reais (BRL) por veículo, com lacunas observadas
              explicitadas como Sem cotação.
            </caption>
            <thead className="sticky top-0 z-10 bg-[#15181D]">
              <tr className="border-b border-white/[0.1]">
                <th
                  scope="col"
                  className="px-4 py-2.5 font-medium text-[#A5A9B1] whitespace-nowrap"
                >
                  Mês de referência
                </th>
                {seriesList.map((series) => (
                  <th
                    key={series.vehicleId}
                    scope="col"
                    className="px-4 py-2.5 text-right font-medium text-[#F2F1F0]"
                  >
                    {series.identityLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...prepared.months].reverse().map((month) => (
                <tr
                  key={month}
                  className="border-b border-white/[0.06] last:border-b-0 hover:bg-white/[0.02]"
                >
                  <th
                    scope="row"
                    className="px-4 py-2 font-mono font-medium text-[#E5E7EB] whitespace-nowrap"
                  >
                    {month}
                    <span className="ml-2 font-sans text-[11px] font-normal text-[#969AA3]">
                      {formatMonthLong(month)}
                    </span>
                  </th>
                  {seriesList.map((series, index) => {
                    const point = prepared.seriesMaps[index]?.get(month);
                    const hasPrice =
                      point && point.status === 'observed' && point.priceBrl !== null;
                    return (
                      <td
                        key={`${series.vehicleId}-${month}`}
                        className="px-4 py-2 text-right font-mono tabular-nums whitespace-nowrap"
                      >
                        {hasPrice ? (
                          <span className="text-[#F2F1F0]">
                            {formatBrlDisplay(point.priceBrl!)}
                          </span>
                        ) : (
                          <span
                            className="font-sans italic text-[#969AA3]"
                            title="Lacuna observada — sem registro FIPE neste mês"
                          >
                            Sem cotação
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
