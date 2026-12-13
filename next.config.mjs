/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['express', 'multer', 'nodemailer', 'pdf-lib', 'pg', 'mongodb', 'sql.js'],
  outputFileTracingIncludes: {
    '/**': ['./server/**/*', './node_modules/sql.js/dist/**/*']
  },
  images: {
    unoptimized: true
  }
};

export default nextConfig;
