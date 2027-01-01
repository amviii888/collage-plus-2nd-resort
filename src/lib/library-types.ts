export interface BookUnitFile {
  id: string;
  title: string;
  fileUrl: string; // PDF, image or document URL
  fileType: 'pdf' | 'image' | 'file';
  pageCount?: number;
  pages?: string[]; // Multiple images or page scans
  allowDownload?: boolean;
}

export interface BookUnit {
  id: string;
  title: string;
  description?: string;
  files: BookUnitFile[];
}

export interface LibraryReaderSecurityConfig {
  // Diagonal repeating watermark
  showDiagonalWatermark: boolean;
  diagonalOpacity: number; // 0.05 to 0.60
  diagonalFontSize?: number; // 10 to 36 (px)
  diagonalShowName: boolean;
  diagonalShowCode: boolean;
  diagonalShowPhone: boolean;
  customWatermarkText?: string;

  // Moving floating watermark badge
  showMovingWatermark: boolean;
  movingOpacity: number; // 0.10 to 0.90
  movingMovementType: 'wandering' | 'corner_cycle' | 'fixed';
  movingSpeed: 'ultra_slow' | 'slow' | 'normal' | 'fast';
  movingShowName: boolean;
  movingShowCode: boolean;
  movingShowPhone: boolean;

  // Corner QR verification stamp
  showQrStamp: boolean;
  qrPosition: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
  qrOpacity: number; // 0.15 to 1.0
  qrShowName: boolean;
  qrShowCode: boolean;
}

export const DEFAULT_LIBRARY_READER_SECURITY: LibraryReaderSecurityConfig = {
  showDiagonalWatermark: true,
  diagonalOpacity: 0.14,
  diagonalFontSize: 14,
  diagonalShowName: true,
  diagonalShowCode: true,
  diagonalShowPhone: false,
  customWatermarkText: '',

  showMovingWatermark: true,
  movingOpacity: 0.42,
  movingMovementType: 'corner_cycle',
  movingSpeed: 'slow',
  movingShowName: true,
  movingShowCode: true,
  movingShowPhone: false,

  showQrStamp: true,
  qrPosition: 'bottom-left',
  qrOpacity: 0.65,
  qrShowName: true,
  qrShowCode: true,
};

export interface LibrarySettings {
  accessCode?: string; // Legacy optional field (library is now open to students)
  iconPath?: string; // Custom icon path for library in header
  isLocked?: boolean;
  readerSecurity?: Partial<LibraryReaderSecurityConfig>;
  updatedAt?: any;
  updatedBy?: string;
}

export interface LibraryBook {
  id: string;
  title: string;
  author: string;
  description: string;
  price: number; // In EGP
  category: string;
  coverUrl?: string;
  pdfUrl?: string; // Cloudinary / Secure PDF URL
  pages?: string[]; // Cloudinary URLs of multiple pages
  units?: BookUnit[]; // Units / collections system
  allowDownload?: boolean; // True: students can download, False: preview/read-only protected
  pageCount?: number;
  isAvailable?: boolean;
  edition?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface LibraryRequest {
  id: string;
  bookId: string;
  bookTitle: string;
  bookPrice: number;
  studentId: string;
  studentName: string;
  studentPhone: string;
  studentBarcode: string;
  status: 'pending' | 'granted' | 'rejected';
  note?: string;
  createdAt: any;
  resolvedAt?: any;
  resolvedBy?: string;
}

export interface BookAccess {
  id?: string;
  bookId: string;
  granted: boolean;
  grantedAt: any;
  grantedBy?: string;
  librarianEmail?: string;
}
