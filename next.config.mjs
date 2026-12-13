/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['express', 'multer', 'nodemailer', 'pdf-lib', 'pg', 'mongodb'],
  outputFileTracingIncludes: {
    '/**': ['./server/**/*']
  },
  images: {
    unoptimized: true
  }
};

export default nextConfig;
