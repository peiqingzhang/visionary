import { BskyAgent } from '@atproto/api';

export const bskyAgent = new BskyAgent({ service: 'https://bsky.social' });

export const connectBluesky = async (identifier: string, password: string) => {
  try {
    await bskyAgent.login({ identifier, password });
    return true;
  } catch (error) {
    console.error('Bluesky login failed:', error);
    throw error;
  }
};

const resizeImage = (dataUrl: string, maxSize: number = 975000): Promise<Uint8Array> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let { width, height } = img;
      let quality = 0.85;

      // Scale down if dimensions are very large
      const maxDim = 2048;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, width, height);

      // Reduce quality until under maxSize
      let base64 = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      while (base64.length * 0.75 > maxSize && quality > 0.1) {
        quality -= 0.1;
        base64 = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      }

      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      resolve(bytes);
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
};

export const postToBluesky = async (text: string, base64Image?: string | null) => {
  let embed;

  if (base64Image) {
    const dataUrl = base64Image.startsWith('data:') ? base64Image : `data:image/jpeg;base64,${base64Image}`;
    const bytes = await resizeImage(dataUrl);

    const { data } = await bskyAgent.uploadBlob(bytes, { encoding: 'image/jpeg' });

    embed = {
      $type: 'app.bsky.embed.images',
      images: [{ alt: 'Image posted via Visionary Assistant', image: data.blob }]
    };
  }

  await bskyAgent.post({
    text,
    embed
  });
};

export const readBlueskyFeed = async () => {
  const { data } = await bskyAgent.getTimeline({ limit: 5 });
  
  if (!data.feed || data.feed.length === 0) {
    return "Your timeline is empty.";
  }

  const posts = data.feed.map((item: any) => {
    const post = item.post;
    const author = post.author.displayName || post.author.handle;
    const text = (post.record as any).text || '';
    
    let imageDesc = '';
    if (post.embed && post.embed.$type === 'app.bsky.embed.images#view') {
      const images = (post.embed as any).images;
      if (images && images.length > 0) {
        const altTexts = images.map((img: any) => img.alt || 'No description provided').join('; ');
        imageDesc = ` [Attached Image(s): ${altTexts}]`;
      }
    }

    return `${author} posted: "${text}"${imageDesc}`;
  });

  return posts.join('\n\n---\n\n');
};
