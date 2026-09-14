import express from 'express';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
    CallToolRequestSchema,
    ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { figma } from './figma.js';
import dotenv from 'dotenv';
import crypto from 'node:crypto';

dotenv.config();

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 3845;

const transports = new Map();


function createMcpServer() {
    const server = new Server(
        {
            name: 'antigravity-figma-mcp',
            version: '1.0.0',
        },
        {
            capabilities: {
                tools: {},
            },
        }
    );


    server.setRequestHandler(
        ListToolsRequestSchema,
        async () => ({
            tools: [
                {
                    name: 'get_figma_design',
                    description:
                        'Get Figma design data (JSON) for a specific URL or file/node.',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            url: {
                                type: 'string',
                            },
                            fileKey: {
                                type: 'string',
                            },
                            nodeId: {
                                type: 'string',
                            },
                        },
                    },
                },

                {
                    name: 'get_figma_image_url',
                    description:
                        'Get the rendered image URL for a Figma node.',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            fileKey: {
                                type: 'string',
                            },
                            nodeId: {
                                type: 'string',
                            },
                        },
                        required: [
                            'fileKey',
                            'nodeId',
                        ],
                    },
                },

                {
                    name: 'ping',
                    description:
                        'Test MCP connection.',
                    inputSchema: {
                        type: 'object',
                        properties: {},
                    },
                },
            ],
        })
    );


    server.setRequestHandler(
        CallToolRequestSchema,
        async (request) => {

            const {
                name,
                arguments: args = {},
            } = request.params;


            console.log(
                'Tool call:',
                name,
                args
            );


            try {

                if (name === 'ping') {
                    return {
                        content: [
                            {
                                type: 'text',
                                text: 'pong',
                            },
                        ],
                    };
                }


                if (name === 'get_figma_design') {

                    let {
                        fileKey,
                        nodeId,
                        url,
                    } = args;


                    if (url) {
                        const parsed = figma.parseUrl(url);

                        if (parsed) {
                            fileKey = parsed.fileKey;
                            nodeId = parsed.nodeId;
                        }
                    }


                    if (!fileKey) {
                        throw new Error(
                            'File Key is required'
                        );
                    }


                    const data = nodeId
                        ? await figma.getNode(
                            fileKey,
                            nodeId
                        )
                        : await figma.getFile(
                            fileKey
                        );


                    return {
                        content: [
                            {
                                type: 'text',
                                text: JSON.stringify(
                                    data,
                                    null,
                                    2
                                ),
                            },
                        ],
                    };
                }



                if (name === 'get_figma_image_url') {

                    const {
                        fileKey,
                        nodeId,
                    } = args;


                    const data =
                        await figma.getImage(
                            fileKey,
                            nodeId
                        );


                    return {
                        content: [
                            {
                                type: 'text',
                                text: JSON.stringify(
                                    data,
                                    null,
                                    2
                                ),
                            },
                        ],
                    };
                }


                throw new Error(
                    `Unknown tool: ${name}`
                );


            } catch (error) {

                return {
                    content: [
                        {
                            type: 'text',
                            text:
                                `Error: ${error.message}`,
                        },
                    ],
                    isError: true,
                };
            }
        }
    );


    return server;
}



app.post('/mcp', async (req, res) => {

    try {

        const sessionId =
            req.headers['mcp-session-id'];


        let transport;


        if (sessionId && transports.has(sessionId)) {

            transport =
                transports.get(sessionId);

        } else {

            const server =
                createMcpServer();


            transport =
                new StreamableHTTPServerTransport({
                    sessionIdGenerator:
                        () => crypto.randomUUID(),
                });


            transport.onclose = () => {

                if (transport.sessionId) {
                    transports.delete(
                        transport.sessionId
                    );
                }

            };


            await server.connect(
                transport
            );

        }


        await transport.handleRequest(
            req,
            res,
            req.body
        );


        if (transport.sessionId) {

            transports.set(
                transport.sessionId,
                transport
            );

        }


    } catch (error) {

        console.error(
            'MCP error:',
            error
        );

        if (!res.headersSent) {
            res.status(500).json({
                error: error.message,
            });
        }
    }

});



app.get('/mcp', async (req, res) => {

    const sessionId =
        req.headers['mcp-session-id'];


    if (!sessionId || !transports.has(sessionId)) {

        res.status(400).send(
            'Missing MCP session'
        );

        return;
    }


    await transports
        .get(sessionId)
        .handleRequest(req, res);

});



app.delete('/mcp', async (req, res) => {

    const sessionId =
        req.headers['mcp-session-id'];


    const transport =
        transports.get(sessionId);


    if (transport) {

        await transport.close();

        transports.delete(
            sessionId
        );
    }


    res.status(200).end();

});



app.listen(PORT, () => {

    console.log(
        `Figma MCP Server running on http://localhost:${PORT}/mcp`
    );

});