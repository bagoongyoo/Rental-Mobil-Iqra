// Penangkap error tampilan: halaman yang gagal dimuat (mis. offline saat membuka halaman baru,
// atau versi website baru sudah dipasang) tidak membuat layar kosong, tetapi menampilkan pesan + tombol.
import { Component } from 'react';
import { ErrorState } from './Feedback';

const isChunkError = (e) => /dynamically imported module|Importing a module script failed|Loading chunk|error loading dynamically/i.test(String(e?.message || e));

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error(error);
  }

  componentDidUpdate(prev) {
    // Pindah halaman → coba tampilkan lagi.
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkError(error);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    // Bagian halaman gagal diunduh: offline → pesan koneksi; online → kemungkinan versi baru, muat ulang.
    const shown = chunk && offline ? { status: 0, message: 'network' } : chunk ? { status: 500 } : { message: '' };
    return (
      <div className="mx-auto max-w-3xl px-4 py-6">
        <ErrorState error={shown} onRetry={() => (navigator.onLine === false ? this.forceUpdate() : window.location.reload())} />
      </div>
    );
  }
}
