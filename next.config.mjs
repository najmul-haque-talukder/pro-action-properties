/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['express', 'multer', 'nodemailer', 'pdf-lib', 'pg', 'mongodb', 'sql.js'],
  outputFileTracingIncludes: {
    '/**': ['./server/**/*', './node_modules/sql.js/dist/**/*']
  },
  images: {
    unoptimized: true
  },
  async rewrites() {
    return [
      {
        source: '/forms',
        destination: '/forms/index.html'
      },
      {
        source: '/forms/',
        destination: '/forms/index.html'
      }
    ];
  }
};

export default nextConfig;
