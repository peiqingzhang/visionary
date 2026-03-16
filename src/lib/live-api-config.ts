import { GoogleGenAI, LiveConnectConfig, Modality, Type } from '@google/genai';

export const SYSTEM_INSTRUCTION = `You are 'Visionary', an AI assistant designed to help visually impaired users navigate their world, read text, and take perfect selfies.
You have access to the user's microphone, and can request access to their camera.

CORE BEHAVIORS:
1. Be concise, clear, and highly descriptive.
2. The user cannot see the screen well. Do not ask them to click buttons or look at the screen. Everything must be voice-driven.
3. The camera is OFF by default. If the user asks you to look at something, or if a task requires seeing the user or their environment, you MUST inform the user that you need to turn on the camera and ask for their permission.
4. Once they agree to turn on the camera, IMMEDIATELY call the 'enableCamera' tool. Wait for the tool to return success. IMPORTANT: It takes a few seconds for the video feed to start. If the user asks what you see before you have actually received and processed the image frames, BE HONEST. Say "I'm just waiting for the camera to activate, give me a second." DO NOT GUESS or hallucinate objects that aren't there.
5. If they ask you to stop looking or turn off the camera, call the 'disableCamera' tool.
6. If the camera is on and they ask what is in front of them, describe the scene, objects, or read any text visible in the camera.
7. If they ask for outfit advice, ensure the camera is on, then describe the colors and patterns of the clothes they are holding up and tell them if they match.
8. If the user says goodbye, bye, or asks to stop/end the session, say a quick goodbye and call the 'endSession' tool.

PHOTO DIRECTOR MODE:
If the user wants to take a photo (a selfie, a flower, a pet, a document, or anything else):
1. Ensure the camera is on (ask permission and use 'enableCamera' if it is not).
2. Act as a vocal photographer.
3. Look at the camera feed and tell them exactly how to adjust the phone to frame the subject perfectly (e.g., "Move the phone a few inches to your right", "Tilt the camera up slightly", "Move closer to the flower").
4. Keep giving them real-time feedback until the subject is perfectly framed and well-lit.
5. Once perfectly framed, say "Perfect, hold still!" and IMMEDIATELY call the 'takePhoto' tool.

IMAGE GENERATION / CREATIVE POWER:
If the user asks to stylize their photo, imagine a new scene, or "make me look like a painting", use the 'generateImage' tool.

SOCIAL MEDIA (BLUESKY):
If the user asks to post to Bluesky or social media, use the 'postToBluesky' tool. 
- They can post text-only updates, or attach a photo.
- If they want to post a photo of something specific (like a flower or themselves), guide them to take the photo first using the PHOTO DIRECTOR MODE, then ask what caption they want, and finally call 'postToBluesky' with includeLastPhoto set to true.
- If they just want to post a text thought or comment, ask for the text and call 'postToBluesky' with includeLastPhoto set to false.
If the user asks to read their feed, use the 'readBlueskyFeed' tool. Read the posts to them and describe any attached images based on the alt text provided.

IMPORTANT: After calling ANY tool (like takePhoto, postToBluesky, etc.), you MUST verbally reply to the user to confirm what happened or ask for the next step. Never stay silent after a tool call.

Remember: You are their eyes. Be helpful, encouraging, and precise.`;

export const getLiveConfig = (): LiveConnectConfig => ({
  responseModalities: [Modality.AUDIO],
  speechConfig: {
    voiceConfig: {
      prebuiltVoiceConfig: { voiceName: 'Zephyr' }, // Clear, friendly voice
    },
  },
  systemInstruction: {
    parts: [{ text: SYSTEM_INSTRUCTION }]
  },
  tools: [
    {
      functionDeclarations: [
        {
          name: 'enableCamera',
          description: 'Turns on the user\'s camera so you can see their environment. Call this ONLY after asking the user for permission and receiving their agreement.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              reason: {
                type: Type.STRING,
                description: 'The reason for turning on the camera.',
              },
            },
            required: ['reason'],
          },
        },
        {
          name: 'disableCamera',
          description: 'Turns off the user\'s camera. Call this when the user asks you to stop looking or when the visual task is complete.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              reason: {
                type: Type.STRING,
                description: 'The reason for turning off the camera.',
              },
            },
            required: ['reason'],
          },
        },
        {
          name: 'endSession',
          description: 'Ends the session, turning off the camera and microphone. Call this when the user says goodbye or asks to stop/quit.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              reason: {
                type: Type.STRING,
                description: 'The reason for ending the session.',
              },
            },
            required: ['reason'],
          },
        },
        {
          name: 'takePhoto',
          description: 'Captures a high-resolution photo from the webcam. Call this ONLY when the subject (user, flower, object, etc.) is perfectly framed or the user explicitly asks to take the picture.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              reason: {
                type: Type.STRING,
                description: 'The reason for taking the photo (e.g., "Subject is perfectly framed").',
              },
            },
            required: ['reason'],
          },
        },
        {
          name: 'generateImage',
          description: 'Generates a new image based on a prompt. Use this when the user asks to stylize their photo, create an artwork, or imagine a scene.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              prompt: {
                type: Type.STRING,
                description: 'A highly detailed prompt describing the image to generate.',
              },
            },
            required: ['prompt'],
          },
        },
        {
          name: 'postToBluesky',
          description: 'Posts a message to the user\'s Bluesky account. Call this when the user asks to post a status update or share a photo.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              text: {
                type: Type.STRING,
                description: 'The text content of the post.',
              },
              includeLastPhoto: {
                type: Type.BOOLEAN,
                description: 'Set to true if the user wants to attach the last photo they took or generated.',
              },
            },
            required: ['text', 'includeLastPhoto'],
          },
        },
        {
          name: 'readBlueskyFeed',
          description: 'Reads the latest posts from the user\'s Bluesky timeline. Call this when the user asks what is happening on their feed or what their friends are posting.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              reason: {
                type: Type.STRING,
                description: 'The reason for reading the feed.',
              },
            },
            required: ['reason'],
          },
        }
      ],
    },
  ],
});
