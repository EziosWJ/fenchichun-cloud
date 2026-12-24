import { useEffect, useState } from 'react';
import { Table } from 'antd';
import type { TableProps } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import styles from './CustomerSettlementPage.module.css';

export function LocalPagedTable<T extends object>({
  rowKey,
  columns,
  dataSource,
  loading = false,
  resetKey,
  scroll,
  rowClassName,
  summary,
}: {
  rowKey: TableProps<T>['rowKey'];
  columns: ColumnsType<T>;
  dataSource: T[];
  loading?: boolean;
  resetKey: string;
  scroll?: TableProps<T>['scroll'];
  rowClassName?: TableProps<T>['rowClassName'];
  summary?: TableProps<T>['summary'];
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  useEffect(() => {
    setPage(1);
  }, [resetKey]);
  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(dataSource.length / pageSize));
    if (page > maxPage) setPage(maxPage);
  }, [dataSource.length, page, pageSize]);
  return (
    <Table<T>
      className={styles.nowrapTable}
      rowKey={rowKey}
      size="small"
      loading={loading}
      dataSource={dataSource}
      columns={columns}
      scroll={scroll}
      rowClassName={rowClassName}
      summary={summary}
      pagination={{
        current: page,
        pageSize,
        total: dataSource.length,
        hideOnSinglePage: true,
        showSizeChanger: true,
        pageSizeOptions: ['10', '20', '50', '100'],
        showTotal: (total) => `共 ${total} 条`,
        onChange: (nextPage, nextSize) => {
          const normalizedSize = Number(nextSize);
          if (normalizedSize !== pageSize) {
            setPageSize(normalizedSize);
            setPage(1);
          } else {
            setPage(nextPage);
          }
        },
      }}
    />
  );
}
